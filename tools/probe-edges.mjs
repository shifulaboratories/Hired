/**
 * The edges of the app, exercised the way a stranger reaches them.
 *
 *   DATABASE_URL=postgresql://…/hired_probe node tools/probe-edges.mjs
 *
 * tools/probe.mjs calls the data layer and the tools directly. This calls the
 * doors in front of them — the REST API's route handler, the browser
 * extension's route handler — with real Request objects and nothing but a
 * token, and the machinery behind the scenes that no request reaches at all:
 * the scheduler's tick, webhook delivery, the import of a file somebody else
 * wrote, and the error stream an admin reads afterwards. Each check is a
 * promise made in a header comment somewhere; this is where it is kept.
 *
 * Same rules as probe.mjs: it REFUSES any database whose name does not contain
 * "probe", every account it makes is @probe.invalid and deleted in `finally`,
 * and it is part of `npm run probe`.
 */
import { createJiti } from "jiti";
import { createHmac } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dbName = new URL(process.env.DATABASE_URL ?? "postgresql://x/none").pathname.slice(1);
if (!dbName.includes("probe")) {
  console.error(`Refusing to run against "${dbName}": the probe only touches a database whose name contains "probe".`);
  process.exit(2);
}

// recordSystemEvent writes a JSON line per event; the checks below cause
// failures on purpose, so keep those lines out of the report.
const quiet = process.env.PROBE_VERBOSE ? null : { error: console.error, log: console.log };
if (quiet) {
  const muted = (original) => (...parts) => {
    if (typeof parts[0] === "string" && parts[0].startsWith('{"at":')) return;
    if (typeof parts[0] === "string" && parts[0].startsWith("prisma:")) return;
    original(...parts);
  };
  console.error = muted(quiet.error);
  console.log = muted(quiet.log);
}

const jiti = createJiti(import.meta.url, { alias: { "@": path.join(root, "src") }, interopDefault: true });
const load = (file) => jiti.import(path.join(root, "src", file));

const { db } = await load("lib/db.ts");
const pipeline = await load("lib/data/pipeline.ts");
const connections = await load("lib/data/connections.ts");
const extension = await load("lib/data/extension.ts");
const webhooks = await load("lib/data/webhooks.ts");
const scheduled = await load("lib/data/scheduled.ts");
const system = await load("lib/data/system.ts");
const transfer = await load("lib/data/transfer.ts");
const sample = await load("lib/data/sample.ts");
const spreadsheet = await load("lib/data/spreadsheet-import.ts");
const settingsLib = await load("lib/settings.ts");
const jobs = await load("lib/jobs.ts");
const api = await load("app/api/v1/[[...path]]/route.ts");
const extensionRoute = await load("app/api/extension/[token]/route.ts");
const health = await load("app/api/health/route.ts");
const mcpRoute = await load("app/api/mcp/[token]/route.ts");
const mcpHeaderRoute = await load("app/api/mcp/route.ts");
const oauth = await load("lib/data/oauth.ts");
const tokenRoute = await load("app/api/oauth/token/route.ts");
const authorizeRoute = await load("app/api/oauth/authorize/route.ts");
const unsubscribeRoute = await load("app/api/unsubscribe/[token]/route.ts");
const emailLib = await load("lib/email.ts");
const emailLinks = await load("lib/email-links.ts");

const freeRoute = await load("app/api/free/[tool]/route.ts");
const inboxLib = await load("lib/data/inbox.ts");
const planLib = await load("lib/data/plan.ts");
const feedLib = await load("lib/data/feed.ts");

let passed = 0;
const failures = [];
async function check(name, fn) {
  try {
    await fn();
    passed += 1;
  } catch (error) {
    failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
function ok(condition, message) {
  if (!condition) throw new Error(message);
}
async function refuses(promise, pattern) {
  try {
    await promise;
  } catch (error) {
    if (pattern && !pattern.test(String(error?.message ?? error))) throw new Error(`refused, but with: ${error?.message}`);
    return;
  }
  throw new Error("did not refuse");
}

const stamp = Date.now().toString(36);
const made = [];
async function person(label, extra = {}) {
  const user = await db.user.create({
    data: { email: `${label}-${stamp}@probe.invalid`, name: `Probe ${label}`, passwordHash: "x", isActive: true, ...extra },
  });
  made.push(user.id);
  return user;
}

/** One REST call, the way a script would make it. */
async function rest(token, method, route, body) {
  const pathParts = route.split("?")[0].split("/").filter(Boolean);
  const headers = { "user-agent": "probe-edges" };
  if (token) headers.authorization = `Bearer ${token}`;
  const init = { method, headers };
  if (body !== undefined) {
    init.body = typeof body === "string" ? body : JSON.stringify(body);
    headers["content-type"] = "application/json";
  }
  const request = new Request(`http://probe.invalid/api/v1/${route}`, init);
  const handler = method === "GET" ? api.GET : api.POST;
  const response = await handler(request, { params: Promise.resolve({ path: pathParts }) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, text };
}

/** One MCP POST to a connection URL, JSON-RPC in and out. */
async function mcp(token, body, headers = {}) {
  const request = new Request(`http://probe.invalid/api/mcp/${token}`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json", "user-agent": "probe-edges", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const response = await mcpRoute.POST(request, { params: Promise.resolve({ token }) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, text };
}
const call = (id, name, args) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });

/** One extension call. */
async function ext(token, body) {
  const request = new Request(`http://probe.invalid/api/extension/${token}`, {
    method: "POST",
    headers: { "content-type": "application/json", "user-agent": "probe-edges" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const response = await extensionRoute.POST(request, { params: Promise.resolve({ token }) });
  return { status: response.status, body: await response.json() };
}


/**
 * A real PDF, written by hand: one page, Helvetica, a text run at each (x, y).
 * Enough for pdfjs to read positions from, which is all the checker uses.
 */
function pdfOf(runs) {
  const esc = (text) => text.replace(/[\\()]/g, (c) => "\\" + c);
  const stream = runs.map(([x, y, text]) => `BT /F1 10 Tf ${x} ${y} Td (${esc(text)}) Tj ET`).join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(body));
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(body);
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) body += `${String(offset).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(body, "latin1"));
}

/** One call to a free tool, from a stranger's address. */
async function free(tool, body, contentType) {
  const request = new Request(`http://probe.invalid/api/free/${tool}`, {
    method: "POST",
    headers: { "content-type": contentType, "x-forwarded-for": `203.0.113.${(Date.now() % 200) + 1}` },
    body,
  });
  const response = await freeRoute.POST(request, { params: Promise.resolve({ tool }) });
  return { status: response.status, body: await response.json() };
}

/** Run fn with the given Setting values, putting the old ones back after. */
async function withSettings(values, fn) {
  const keys = Object.keys(values);
  const saved = await db.setting.findMany({ where: { key: { in: keys } } });
  try {
    for (const [key, value] of Object.entries(values)) await settingsLib.setSetting(key, value);
    return await fn();
  } finally {
    await db.setting.deleteMany({ where: { key: { in: keys } } });
    for (const row of saved) await db.setting.create({ data: row });
  }
}

const eventsSince = async (since, source) =>
  db.systemEvent.findMany({ where: { source, createdAt: { gte: since } }, orderBy: { createdAt: "asc" } });

try {
  const a = await person("a");
  const b = await person("b");
  const aConn = await connections.createConnection(a.id, { name: "Probe A", scope: "FULL" });
  const bConn = await connections.createConnection(b.id, { name: "Probe B", scope: "FULL" });

  // --- The REST API ---------------------------------------------------------

  await check("REST: no token, a wrong token and a token of the wrong kind are all a 401", async () => {
    for (const token of [null, "rsm_nothing", "ext_nothing", "Bearer"]) {
      const res = await rest(token, "GET", "");
      ok(res.status === 401, `${token}: ${res.status}`);
      ok(!res.text.includes("probe.invalid") || res.text.includes("Bearer rsm_"), "a 401 named an account");
    }
  });

  await check("REST: a suspended account's token stops working, and comes back", async () => {
    const c = await person("suspended");
    const conn = await connections.createConnection(c.id, { scope: "FULL" });
    ok((await rest(conn.token, "GET", "")).status === 200, "a working token was refused");
    await db.user.update({ where: { id: c.id }, data: { isActive: false } });
    ok((await rest(conn.token, "GET", "")).status === 401, "a suspended account's token still worked");
    await db.user.update({ where: { id: c.id }, data: { isActive: true } });
    ok((await rest(conn.token, "GET", "")).status === 200, "reactivating did not bring it back");
  });

  await check("REST: a rotated token dies at once, a deleted connection too", async () => {
    const conn = await connections.createConnection(a.id, { name: "Rotate me" });
    const fresh = await connections.rotateConnection(a.id, conn.id);
    ok((await rest(conn.token, "GET", "")).status === 401, "the old token still worked after rotation");
    ok((await rest(fresh, "GET", "")).status === 200, "the new token did not work");
    await connections.deleteConnection(a.id, conn.id);
    ok((await rest(fresh, "GET", "")).status === 401, "a deleted connection's token still worked");
  });

  await check("REST: the root names the caller and nobody else", async () => {
    const res = await rest(aConn.token, "GET", "");
    ok(res.status === 200 && res.body.data.you.email === a.email, JSON.stringify(res.body).slice(0, 200));
    ok(!res.text.includes(b.email), "another account appeared");
  });

  await check("REST: a member is never served an admin tool, by list, by name or by POST", async () => {
    const list = await rest(aConn.token, "GET", "tools");
    ok(list.status === 200 && list.body.data.length > 50, `listed ${list.body?.data?.length}`);
    ok(!list.body.data.some((tool) => tool.name.startsWith("admin_")), "an admin tool was listed to a member");
    const run = await rest(aConn.token, "POST", "tools/admin_list_users", {});
    ok(run.status === 404, `admin_list_users answered ${run.status}`);
    ok(!run.text.includes(b.email), "admin_list_users leaked an address to a member");
  });

  await check("REST: a narrowed connection is refused what it is not served, through every route", async () => {
    const narrow = await connections.createConnection(a.id, { name: "Read only", scope: "READONLY" });
    try {
      const write = await rest(narrow.token, "POST", "tools/create_application", { company: "Nope", roleTitle: "Nope" });
      ok(write.status === 404, `a READONLY connection reached create_application: ${write.status}`);
      ok((await db.application.count({ where: { userId: a.id, roleTitle: "Nope" } })) === 0, "the write landed anyway");
      const pipelineOnly = await connections.createConnection(a.id, { name: "Pipeline", scope: "PIPELINE" });
      const role = await db.role.create({ data: { userId: a.id, company: "Scoped", title: "Scoped" } });
      const read = await rest(pipelineOnly.token, "GET", `roles/${role.id}`);
      ok(read.status === 403 && !read.text.includes("Scoped"), `a PIPELINE connection read a role: ${read.status}`);
      await connections.deleteConnection(a.id, pipelineOnly.id);
    } finally {
      await connections.deleteConnection(a.id, narrow.id);
    }
  });

  await check("REST: a GET never runs a tool that writes, and a bad body is a 400 before any tool runs", async () => {
    const get = await rest(aConn.token, "GET", "tools/create_application?company=X&roleTitle=Y");
    ok(get.status === 405, `GET create_application answered ${get.status}`);
    ok((await db.application.count({ where: { userId: a.id, roleTitle: "Y" } })) === 0, "a GET wrote an application");
    for (const body of ["not json", "[1,2]", "null", '"text"']) {
      const res = await rest(aConn.token, "POST", "tools/create_application", body);
      ok(res.status === 400, `${body} answered ${res.status}`);
    }
    const shorthand = await rest(aConn.token, "POST", "applications", {});
    ok(shorthand.status === 405, `POST to a shorthand answered ${shorthand.status}`);
    ok((await rest(aConn.token, "GET", "nowhere")).status === 404, "an unknown path was not a 404");
    ok((await rest(aConn.token, "GET", "applications/x/y")).status === 404, "a too-deep path was not a 404");
  });

  await check("REST: a write lands for its caller, and the other account cannot see or change it", async () => {
    const created = await rest(aConn.token, "POST", "tools/create_application", { company: `Rest ${stamp}`, roleTitle: "Engineer" });
    ok(created.status === 200, `create answered ${created.status}: ${created.text.slice(0, 200)}`);
    const row = await db.application.findFirst({ where: { userId: a.id, roleTitle: "Engineer", company: { name: `Rest ${stamp}` } } });
    ok(row, "the application did not land under its caller");
    const mine = await rest(aConn.token, "GET", "applications");
    ok(mine.status === 200 && mine.text.includes(`Rest ${stamp}`), "the list shorthand missed it");
    const theirs = await rest(bConn.token, "GET", "applications");
    ok(theirs.status === 200 && !theirs.text.includes(`Rest ${stamp}`), "another account listed it");
    const peek = await rest(bConn.token, "GET", `applications/${row.id}`);
    ok(peek.status === 404 && !peek.text.includes(`Rest ${stamp}`), `another account read it by id: ${peek.status}`);
    const move = await rest(bConn.token, "POST", "tools/move_application_stage", { id: row.id, stage: "LOST" });
    ok(move.status === 422, `another account moved it: ${move.status}`);
    ok((await db.application.findUnique({ where: { id: row.id } })).stage !== "LOST", "the stage changed anyway");
  });

  await check("REST: a tool that throws is a 422, and the error stream has its name but not its arguments", async () => {
    const since = new Date();
    const secret = `private-words-${stamp}`;
    const res = await rest(aConn.token, "POST", "tools/get_application", { id: secret });
    ok(res.status === 422 && typeof res.body.error === "string", `answered ${res.status}`);
    const events = await eventsSince(since, "api");
    ok(events.length === 1, `${events.length} api events recorded`);
    ok(events[0].detail === "get_application" && events[0].userEmail === a.email, JSON.stringify(events[0]));
    // The message may echo an id back, which is the caller's own; the
    // arguments object itself is never written.
    ok(!events[0].detail.includes(secret), "the arguments reached the detail column");
  });

  await check("REST: a shorthand id that is missing or someone else's is a 404, kept out of the error stream", async () => {
    const since = new Date();
    for (const resource of ["applications", "companies", "contacts", "resumes", "roles", "interviews", "letters"]) {
      const res = await rest(aConn.token, "GET", `${resource}/not-an-id-${stamp}`);
      ok(res.status === 404 && typeof res.body.error === "string", `${resource}: answered ${res.status} ${res.text.slice(0, 120)}`);
    }
    const theirs = await pipeline.createApplication(b.id, { company: `Not yours ${stamp}`, roleTitle: "Theirs" });
    const res = await rest(aConn.token, "GET", `applications/${theirs.id}`);
    ok(res.status === 404 && !res.text.includes("Not yours"), `another account's application: ${res.status}`);
    ok((await eventsSince(since, "api")).length === 0, "a missing id was recorded as an instance error");
  });

  await check("REST: query-string arguments are typed by the tool's own schema", async () => {
    const res = await rest(aConn.token, "GET", "applications?limit=1&includeClosed=true");
    ok(res.status === 200, `answered ${res.status}: ${res.text.slice(0, 200)}`);
  });

  // --- The MCP connection URL ------------------------------------------------

  await check("MCP: a wrong or suspended token is a 401 before any JSON is read", async () => {
    ok((await mcp("rsm_nothing", "not even json")).status === 401, "a wrong token was not a 401");
    ok((await mcp("ext_nothing", { jsonrpc: "2.0", id: 1, method: "tools/list" })).status === 401, "a wrong kind was not a 401");
  });

  await check("MCP: a bad body is a JSON-RPC error, never a crash", async () => {
    const bad = await mcp(aConn.token, "{not json");
    ok(bad.status === 400 && bad.body.error?.code === -32700, `invalid JSON: ${bad.text}`);
    const empty = await mcp(aConn.token, []);
    ok(empty.status === 400, `an empty batch answered ${empty.status}`);
    const junk = await mcp(aConn.token, { jsonrpc: "2.0", id: 1 });
    ok(junk.status === 200 && junk.body.error?.code === -32600, `a message with no method: ${junk.text}`);
  });

  await check("MCP: a member's tool list holds no admin tool, and calling one by name is refused", async () => {
    const list = await mcp(aConn.token, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    const names = list.body.result.tools.map((tool) => tool.name);
    ok(names.length > 50 && !names.some((name) => name.startsWith("admin_")), `${names.length} tools, admin among them`);
    const res = await mcp(aConn.token, call(2, "admin_list_users", {}));
    ok(res.text.includes("admin") && !res.text.includes(b.email), `admin_list_users: ${res.text.slice(0, 200)}`);
    ok(res.body.error || res.body.result?.isError, "an admin tool answered a member without an error");
  });

  await check("MCP: a page on a foreign origin is refused, and the refusal is recorded", async () => {
    const since = new Date();
    const res = await mcp(aConn.token, { jsonrpc: "2.0", id: 1, method: "tools/list" }, { origin: "https://evil.example" });
    ok(res.status === 403, `a foreign origin answered ${res.status}`);
    const events = await eventsSince(since, "mcp.origin");
    ok(events.length === 1 && events[0].level === "WARN" && events[0].userEmail === a.email, `${events.length} origin events`);
  });

  await check("MCP: a tool that throws is an error result, recorded with the tool's name and not its arguments", async () => {
    const since = new Date();
    const secret = `private-mcp-${stamp}`;
    const res = await mcp(aConn.token, call(3, "get_application", { id: secret }));
    ok(res.status === 200 && (res.body.result?.isError || res.body.error), `answered ${res.text.slice(0, 200)}`);
    const events = await eventsSince(since, "mcp.tool");
    ok(events.length >= 1, "nothing was recorded for a tool that threw");
    ok(events.every((event) => !event.detail.includes(secret)), "the arguments reached the detail column");
  });

  // --- Structured results, the widget, completions and the icon -------------

  // One account with the sample search on it, so the shapes are checked against
  // real rows rather than an empty list that would satisfy any schema.
  const s = await person("structured");
  await sample.loadSampleWorkspace(s.id);
  const sConn = await connections.createConnection(s.id, { name: "Probe S", scope: "FULL" });
  const { STRUCTURED, WIDGET_URI, schemaErrors } = await load("lib/mcp/structured.ts");

  await check("MCP: every promised outputSchema matches what its tool returns on the sample search", async () => {
    const list = await mcp(sConn.token, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    const listed = new Map(list.body.result.tools.map((tool) => [tool.name, tool]));
    for (const name of Object.keys(STRUCTURED)) {
      ok(listed.get(name)?.outputSchema, `${name} is listed without its outputSchema`);
    }
    const apps = await mcp(sConn.token, call(2, "list_applications", { includeClosed: true }));
    const rows = apps.body.result.structuredContent?.applications ?? [];
    ok(rows.length >= 5, `list_applications carried ${rows.length} structured rows`);
    const calls = [
      ["pipeline_stats", {}],
      ["list_applications", { includeClosed: true }],
      ...rows.map((row) => ["get_application", { id: row.id }]),
    ];
    for (const [name, args] of calls) {
      const res = await mcp(sConn.token, call(3, name, args));
      const structured = res.body.result?.structuredContent;
      ok(structured, `${name} returned no structuredContent: ${res.text.slice(0, 200)}`);
      const errors = schemaErrors(STRUCTURED[name].outputSchema, structured);
      ok(errors.length === 0, `${name} drifted from its outputSchema: ${errors.slice(0, 5).join("; ")}`);
    }
  });

  await check("MCP: get_application's structured copy is a card, never a second copy of the posting", async () => {
    const first = await db.application.findFirst({ where: { userId: s.id, archivedAt: null } });
    const withPosting = await db.application.update({
      where: { id: first.id },
      data: { jobDescription: `A posting long enough to notice twice, probe ${stamp}. `.repeat(40) },
    });
    const res = await mcp(sConn.token, call(4, "get_application", { id: withPosting.id }));
    const text = res.body.result.content.find((block) => block.type === "text").text;
    ok(text.includes("jobDescription"), "the text block lost the posting");
    ok(!JSON.stringify(res.body.result.structuredContent).includes(withPosting.jobDescription.slice(0, 60)), "the posting was sent twice");
  });

  await check("MCP: the board and card tools point at the widget, and the widget is a readable MCP App", async () => {
    const list = await mcp(sConn.token, { jsonrpc: "2.0", id: 5, method: "tools/list" });
    const meta = (name) => list.body.result.tools.find((tool) => tool.name === name)?._meta?.ui?.resourceUri;
    ok(meta("list_applications") === WIDGET_URI && meta("get_application") === WIDGET_URI, "a widget tool lost its resourceUri");
    const listed = await mcp(sConn.token, { jsonrpc: "2.0", id: 6, method: "resources/list" });
    ok(listed.body.result.resources.some((r) => r.uri === WIDGET_URI), "the widget is not listed");
    const read = await mcp(sConn.token, { jsonrpc: "2.0", id: 7, method: "resources/read", params: { uri: WIDGET_URI } });
    const content = read.body.result?.contents?.[0];
    ok(content?.mimeType === "text/html;profile=mcp-app", `widget mimeType ${content?.mimeType}`);
    ok(content.text.includes("ui/initialize") && !content.text.includes("innerHTML"), "the widget does not speak the protocol, or writes HTML");
  });

  await check("MCP: a workflow argument completes to a readable name and resolves back to its id", async () => {
    const app = await db.application.findFirst({ where: { userId: s.id, archivedAt: null }, include: { company: true } });
    const label = `${app.company.name} · ${app.roleTitle}`;
    const completion = await mcp(sConn.token, {
      jsonrpc: "2.0",
      id: 8,
      method: "completion/complete",
      params: { ref: { type: "ref/prompt", name: "tailor_resume" }, argument: { name: "application_id", value: app.company.name.slice(0, 4) } },
    });
    const values = completion.body.result?.completion?.values ?? [];
    ok(values.includes(label), `completion offered ${JSON.stringify(values).slice(0, 200)}`);
    const other = await mcp(aConn.token, {
      jsonrpc: "2.0",
      id: 9,
      method: "completion/complete",
      params: { ref: { type: "ref/prompt", name: "tailor_resume" }, argument: { name: "application_id", value: app.company.name.slice(0, 4) } },
    });
    ok(!(other.body.result?.completion?.values ?? []).includes(label), "another account was offered this one's application");
    const got = await mcp(sConn.token, {
      jsonrpc: "2.0",
      id: 10,
      method: "prompts/get",
      params: { name: "tailor_resume", arguments: { application_id: label } },
    });
    ok(got.body.result.messages[0].content.text.includes(app.id), "the label did not resolve to the application id");
    const theirs = await mcp(aConn.token, {
      jsonrpc: "2.0",
      id: 11,
      method: "prompts/get",
      params: { name: "tailor_resume", arguments: { application_id: label } },
    });
    ok(!theirs.body.result.messages[0].content.text.includes(app.id), "another account's label resolved to this one's id");
    const kinds = await mcp(sConn.token, {
      jsonrpc: "2.0",
      id: 12,
      method: "completion/complete",
      params: { ref: { type: "ref/prompt", name: "write_letter" }, argument: { name: "kind", value: "co" } },
    });
    ok(kinds.body.result.completion.values.includes("COVER_LETTER"), "letter kinds did not complete");
  });

  await check("MCP: initialize names the server with its icon, and the capabilities say what is served", async () => {
    const res = await mcp(sConn.token, {
      jsonrpc: "2.0",
      id: 13,
      method: "initialize",
      params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "probe", version: "1" } },
    });
    const result = res.body.result;
    ok(result.serverInfo.icons?.[0]?.src.startsWith("data:image/svg+xml;base64,"), "no icon on serverInfo");
    ok(result.capabilities.completions, "completions are not declared");
  });

  // --- The browser extension's address --------------------------------------

  // --- OAuth for MCP (src/lib/data/oauth.ts) --------------------------------
  const { createHash, randomBytes } = await import("node:crypto");
  const pkce = () => {
    const verifier = randomBytes(32).toString("base64url");
    return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
  };
  const BASE = "http://probe.invalid";
  const tokenCall = async (form) => {
    const response = await tokenRoute.POST(
      new Request(`${BASE}/api/oauth/token`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(form).toString(),
      }),
    );
    return { status: response.status, body: await response.json() };
  };
  const headerMcp = async (token) => {
    const response = await mcpHeaderRoute.POST(
      new Request(`${BASE}/api/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }),
    );
    return { status: response.status, challenge: response.headers.get("www-authenticate") };
  };
  /** Register, approve as `user`, exchange: what a client does, minus the browser. */
  async function signIn(user, name = "Probe client") {
    const reg = await oauth.registerClient({ client_name: name, redirect_uris: ["https://client.probe.invalid/cb"] });
    const { verifier, challenge } = pkce();
    const checked = await oauth.checkAuthorizeRequest(
      { response_type: "code", client_id: reg.client_id, redirect_uri: "https://client.probe.invalid/cb", code_challenge: challenge, code_challenge_method: "S256", state: "s" },
      BASE,
    );
    ok(checked.ok, `authorize refused: ${checked.message}`);
    const back = new URL(await oauth.approveAuthorization(user.id, checked.request, BASE));
    const code = back.searchParams.get("code");
    const tokens = await tokenCall({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: reg.client_id, redirect_uri: "https://client.probe.invalid/cb" });
    return { reg, code, verifier, tokens };
  }

  await check("OAuth: no credential on /api/mcp is a 401 that points at the resource metadata", async () => {
    const { status, challenge } = await headerMcp(null);
    ok(status === 401 && /resource_metadata=".*\/\.well-known\/oauth-protected-resource"/.test(challenge ?? ""), `${status} ${challenge}`);
    const path = await mcp("rsm_nope", { jsonrpc: "2.0", id: 1, method: "tools/list" });
    ok(path.status === 401, "path route did not 401");
  });

  await check("OAuth: a sign-in makes a STARTER connection, and its token reaches only that person", async () => {
    const user = await person("oauth");
    const { tokens } = await signIn(user);
    ok(tokens.status === 200 && tokens.body.access_token.startsWith("hat_"), JSON.stringify(tokens.body));
    const row = await db.mcpConnection.findFirst({ where: { userId: user.id, oauthClientId: { not: null } } });
    ok(row?.scope === "STARTER", `scope ${row?.scope}`);
    ok((await headerMcp(tokens.body.access_token)).status === 200, "access token refused");
    ok((await mcp(tokens.body.access_token, { jsonrpc: "2.0", id: 1, method: "tools/list" })).status === 401, "access token accepted in the URL path");
  });

  await check("OAuth: a code works once, only with its verifier, and a refresh token rotates", async () => {
    const user = await person("oauth-code");
    const { reg, code, verifier, tokens } = await signIn(user);
    const again = await tokenCall({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: reg.client_id });
    ok(again.status === 400 && again.body.error === "invalid_grant", "a code was exchanged twice");
    const fresh = await tokenCall({ grant_type: "refresh_token", refresh_token: tokens.body.refresh_token, client_id: reg.client_id });
    ok(fresh.status === 200, JSON.stringify(fresh.body));
    const replay = await tokenCall({ grant_type: "refresh_token", refresh_token: tokens.body.refresh_token, client_id: reg.client_id });
    ok(replay.status === 400 && replay.body.error === "invalid_grant", "a refresh token worked twice");
    ok((await headerMcp(tokens.body.access_token)).status === 401, "the old access token outlived its refresh");

    const other = await signIn(user, "Probe other");
    const theft = await tokenCall({ grant_type: "refresh_token", refresh_token: fresh.body.refresh_token, client_id: other.reg.client_id });
    ok(theft.status === 400, "another client used this client's refresh token");
  });

  await check("OAuth: a wrong PKCE verifier and a foreign resource are refused", async () => {
    const user = await person("oauth-pkce");
    const reg = await oauth.registerClient({ client_name: "Probe pkce", redirect_uris: ["https://client.probe.invalid/cb"] });
    const { challenge } = pkce();
    const foreign = await oauth.checkAuthorizeRequest(
      { response_type: "code", client_id: reg.client_id, redirect_uri: "https://client.probe.invalid/cb", code_challenge: challenge, code_challenge_method: "S256", resource: "https://elsewhere.invalid/mcp" },
      BASE,
    );
    ok(!foreign.ok && foreign.error === "invalid_target", "a token for another resource was offered");
    const checked = await oauth.checkAuthorizeRequest(
      { response_type: "code", client_id: reg.client_id, redirect_uri: "https://client.probe.invalid/cb", code_challenge: challenge, code_challenge_method: "S256" },
      BASE,
    );
    const code = new URL(await oauth.approveAuthorization(user.id, checked.request, BASE)).searchParams.get("code");
    const bad = await tokenCall({ grant_type: "authorization_code", code, code_verifier: pkce().verifier, client_id: reg.client_id });
    ok(bad.status === 400 && bad.body.error === "invalid_grant", JSON.stringify(bad.body));
  });

  await check("OAuth: only registered redirects, loopback on any port, never javascript:", async () => {
    ok(oauth.redirectUriAllowed(["http://localhost/callback"], "http://localhost:51234/callback"), "loopback port");
    ok(oauth.redirectUriAllowed(["http://127.0.0.1/callback"], "http://127.0.0.1:9/callback"), "127.0.0.1 port");
    ok(!oauth.redirectUriAllowed(["http://localhost/callback"], "http://localhost:5/other"), "loopback path");
    ok(!oauth.redirectUriAllowed(["https://a.invalid/cb"], "https://a.invalid:444/cb"), "https port");
    await refuses(oauth.registerClient({ redirect_uris: ["javascript:alert(1)"] }), /scheme/);
    await refuses(oauth.registerClient({ redirect_uris: ["http://example.invalid/cb"] }), /localhost/);
  });

  await check("OAuth: suspension, rotation and deletion each end an OAuth sign-in", async () => {
    const user = await person("oauth-revoke");
    const { tokens } = await signIn(user);
    await db.user.update({ where: { id: user.id }, data: { isActive: false } });
    ok((await headerMcp(tokens.body.access_token)).status === 401, "a suspended account's token worked");
    await db.user.update({ where: { id: user.id }, data: { isActive: true } });
    ok((await headerMcp(tokens.body.access_token)).status === 200, "reinstated account's token did not come back");
    const row = await db.mcpConnection.findFirst({ where: { userId: user.id, oauthClientId: { not: null } } });
    await connections.rotateConnection(user.id, row.id);
    ok((await headerMcp(tokens.body.access_token)).status === 401, "rotation left the OAuth token working");
    const second = await signIn(user);
    await connections.deleteConnection(user.id, row.id);
    ok((await headerMcp(second.tokens.body.access_token)).status === 401, "deletion left the OAuth token working");
  });

  await check("OAuth: reconnecting the same app reuses its connection instead of adding one", async () => {
    const user = await person("oauth-again");
    await signIn(user, "Probe same");
    await signIn(user, "Probe same");
    const rows = await db.mcpConnection.count({ where: { userId: user.id, oauthClientId: { not: null } } });
    ok(rows === 1, `${rows} connections`);
  });

  await check("OAuth: the consent endpoint refuses a cross-site POST before reading anything", async () => {
    const response = await authorizeRoute.POST(
      new Request(`${BASE}/api/oauth/authorize`, {
        method: "POST",
        headers: { origin: "https://evil.invalid", "sec-fetch-site": "cross-site", "content-type": "application/x-www-form-urlencoded" },
        body: "decision=allow",
      }),
    );
    ok(response.status === 403, `${response.status}`);
  });

  await check("extension: an unknown, revoked or rotated key is a 404 that names nobody", async () => {
    const minted = await extension.mintExtensionKey(a.id, "http://probe.invalid");
    const token = minted.url.split("/").pop();
    ok(token.startsWith("ext_"), `minted ${minted.url}`);
    ok((await ext(token, { action: "hello" })).status === 200, "a fresh key was refused");
    const remint = await extension.mintExtensionKey(a.id, "http://probe.invalid");
    const next = remint.url.split("/").pop();
    const stale = await ext(token, { action: "hello" });
    ok(stale.status === 404 && !JSON.stringify(stale.body).includes(a.email), "a replaced key still worked");
    ok((await ext("ext_nothing", { action: "hello" })).status === 404, "an unknown key was not a 404");
    ok((await ext("rsm_nothing", { action: "hello" })).status === 404, "a key of the wrong kind was not a 404");
    await extension.revokeExtensionKey(a.id);
    ok((await ext(next, { action: "hello" })).status === 404, "a revoked key still worked");
  });

  await check("extension: the hourly window refuses past its limit and resets", async () => {
    const minted = await extension.mintExtensionKey(b.id, "http://probe.invalid");
    const token = minted.url.split("/").pop();
    await db.extensionKey.update({ where: { userId: b.id }, data: { windowCount: 600 } });
    ok((await ext(token, { action: "hello" })).status === 429, "the limit did not hold");
    await db.extensionKey.update({ where: { userId: b.id }, data: { windowStartedAt: new Date(Date.now() - 2 * 3600_000) } });
    ok((await ext(token, { action: "hello" })).status === 200, "the window did not reset after an hour");
    const row = await db.extensionKey.findUnique({ where: { userId: b.id } });
    ok(row.windowCount === 1, `the new window started at ${row.windowCount}`);
  });

  await check("extension: a bad body or unknown action is a 400; capture files once, and only for its owner", async () => {
    const minted = await extension.mintExtensionKey(a.id, "http://probe.invalid");
    const token = minted.url.split("/").pop();
    ok((await ext(token, "not json")).status === 400, "a non-JSON body was not a 400");
    ok((await ext(token, { action: "delete_everything" })).status === 400, "an unknown action was not a 400");
    const capture = { action: "capture", url: `https://jobs.example.com/${stamp}`, company: `Ext ${stamp}`, roleTitle: "Designer" };
    const first = await ext(token, capture);
    ok(first.status === 200 && first.body.ok && first.body.created === true, JSON.stringify(first.body));
    const second = await ext(token, capture);
    ok(second.body.ok && second.body.created === false, "a second capture made a duplicate");
    ok((await db.application.count({ where: { userId: a.id, company: { name: `Ext ${stamp}` } } })) === 1, "count is not one");
    ok((await db.application.count({ where: { userId: b.id, company: { name: `Ext ${stamp}` } } })) === 0, "it landed for someone else");
    const status = await ext(token, { action: "status", url: capture.url, company: capture.company });
    ok(status.body.ok && status.body.posting.length === 1, `status saw ${status.body.posting?.length}`);
    const bToken = (await extension.getExtensionKey(b.id, "http://probe.invalid")).url.split("/").pop();
    const peek = await ext(bToken, { action: "status", url: capture.url, company: capture.company });
    ok(peek.body.ok && peek.body.posting.length === 0 && peek.body.company.length === 0, "another key saw the posting");
    const noUrl = await ext(token, { action: "capture", company: "X", roleTitle: "Y" });
    ok(noUrl.body.ok === false, "a capture with no URL saved something");
  });

  await check("extension: a capture past the free plan's cap says so and saves nothing", async () => {
    const c = await person("extcap");
    await pipeline.createApplication(c.id, { company: "Full Co", roleTitle: "Only" });
    const token = (await extension.mintExtensionKey(c.id, "http://probe.invalid")).url.split("/").pop();
    await withSettings({ plan_limits: "1", plan_free_applications: "1" }, async () => {
      const res = await ext(token, { action: "capture", url: "https://jobs.example.com/cap", company: "Cap Ext", roleTitle: "Two" });
      ok(res.body.ok === false && /free plan/.test(res.body.message), JSON.stringify(res.body));
    });
    ok((await db.application.count({ where: { userId: c.id } })) === 1, "the capture landed past the cap");
  });

  // --- Webhooks ---------------------------------------------------------------

  await check("webhooks: only public https addresses are accepted", async () => {
    for (const url of ["http://example.com/hook", "https://localhost/hook", "https://127.0.0.1/hook", "https://10.0.0.1/hook", "https://db/hook", "https://user:pw@example.com/hook", "https://metadata.internal/hook"]) {
      await refuses(webhooks.createWebhook(a.id, { url }), /https|inside a network|credentials|resolve/);
    }
    await refuses(webhooks.createWebhook(a.id, { url: "https://example.com/hook", events: ["application.deleted_forever"] }), /Unknown event/);
    ok((await webhooks.listWebhooks(a.id)).length === 0, "a refused hook was stored");
  });

  await check("webhooks: the signature is HMAC-SHA256 of timestamp.body, verifiable by a receiver", async () => {
    const body = JSON.stringify({ id: "evt_x", type: "ping", data: {} });
    const signed = webhooks.signPayload("whsec_test", "1700000000", body);
    const expected = `sha256=${createHmac("sha256", "whsec_test").update(`1700000000.${body}`).digest("hex")}`;
    ok(signed === expected, `${signed} != ${expected}`);
    ok(webhooks.signPayload("whsec_other", "1700000000", body) !== expected, "a different secret signed the same");
    ok(webhooks.signPayload("whsec_test", "1700000001", body) !== expected, "a replayed timestamp signed the same");
  });

  await check("webhooks: ten failures in a row switch a hook off, once, with an event the admin can read", async () => {
    // Stored directly: the address is one that never resolves, which is the
    // point, and createWebhook refuses those.
    const hook = await db.webhook.create({
      data: { userId: a.id, url: `https://hook-${stamp}.invalid/in`, secret: "whsec_probe", events: [], failures: 8 },
    });
    const since = new Date();
    const first = await webhooks.testWebhook(a.id, hook.id);
    ok(!first.ok && /resolve/.test(first.error), JSON.stringify(first));
    let row = await db.webhook.findUnique({ where: { id: hook.id } });
    ok(row.active && row.failures === 9 && row.lastStatus === null, `after nine: ${JSON.stringify(row)}`);
    await webhooks.testWebhook(a.id, hook.id);
    row = await db.webhook.findUnique({ where: { id: hook.id } });
    ok(!row.active && row.failures === 10, `after ten: active ${row.active}, failures ${row.failures}`);
    await webhooks.testWebhook(a.id, hook.id);
    const events = await eventsSince(since, "webhook");
    ok(events.length === 1 && events[0].level === "WARN" && events[0].detail === hook.id, `${events.length} webhook events`);
    ok(!events[0].message.includes(stamp), "the hook's address reached the event");
    await refuses(webhooks.testWebhook(b.id, hook.id), /No webhook/);
    const back = await webhooks.updateWebhook(a.id, hook.id, { active: true });
    ok(back.active && back.failures === 0, "switching it back on did not clear the count");
    await webhooks.deleteWebhook(a.id, hook.id);
  });

  await check("webhooks: emitting an event never fails or slows the write that caused it", async () => {
    await db.webhook.create({ data: { userId: b.id, url: `https://slow-${stamp}.invalid/in`, secret: "whsec_probe", events: ["application.created"] } });
    const started = Date.now();
    await pipeline.createApplication(b.id, { company: `Hooked ${stamp}`, roleTitle: "Emitter" });
    ok(Date.now() - started < 2000, `the write took ${Date.now() - started}ms with a hook attached`);
    // Give the fire-and-forget delivery a moment to record its failure.
    for (let i = 0; i < 40; i += 1) {
      const row = await db.webhook.findFirst({ where: { userId: b.id } });
      if (row.failures > 0) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const row = await db.webhook.findFirst({ where: { userId: b.id } });
    ok(row.failures === 1 && row.lastError, `the delivery was not attempted: ${JSON.stringify(row)}`);
    await db.webhook.deleteMany({ where: { userId: b.id } });
  });

  // --- The scheduler --------------------------------------------------------

  await check("scheduler: a failing job is released with its error, recorded, and not retried inside its cadence", async () => {
    const original = jobs.SCHEDULED_JOBS.splice(0, jobs.SCHEDULED_JOBS.length);
    await db.jobLease.deleteMany({ where: { name: { in: ["push", "backups"] } } });
    const calls = { push: 0, backups: 0 };
    jobs.SCHEDULED_JOBS.push(
      { name: "push", everyMs: 60_000, run: async () => { calls.push += 1; throw new Error("probe says no"); } },
      { name: "backups", everyMs: 60_000, run: async () => { calls.backups += 1; } },
    );
    const since = new Date();
    try {
      await withSettings({ background_jobs: "1" }, async () => {
        const report = await jobs.tick();
        ok(report.failed.join() === "push" && report.ran.join() === "backups", JSON.stringify(report));
        // A failing job does not stop the jobs after it.
        ok(calls.backups === 1, "the job after a failure did not run");
        const lease = await db.jobLease.findUnique({ where: { name: "push" } });
        ok(lease.lastError === "probe says no" && lease.lockedUntil <= new Date(), JSON.stringify(lease));
        const events = await eventsSince(since, "jobs");
        ok(events.length === 1 && events[0].detail === "push" && /probe says no/.test(events[0].message), `${events.length} job events`);
        const again = await jobs.tick();
        ok(again.ran.length === 0 && again.failed.length === 0 && calls.push === 1, `ran again inside its cadence: ${JSON.stringify(again)}`);
      });
      await withSettings({ background_jobs: "0" }, async () => {
        ok((await jobs.tick()).off === true, "background_jobs off did not stop the tick");
      });
    } finally {
      jobs.SCHEDULED_JOBS.splice(0, jobs.SCHEDULED_JOBS.length, ...original);
      await db.jobLease.deleteMany({ where: { name: { in: ["push", "backups"] } } });
    }
  });

  await check("scheduler: two ticks in one process never overlap, and a held lease is skipped", async () => {
    const original = jobs.SCHEDULED_JOBS.splice(0, jobs.SCHEDULED_JOBS.length);
    await db.jobLease.deleteMany({ where: { name: "push" } });
    let running = 0;
    let most = 0;
    jobs.SCHEDULED_JOBS.push({
      name: "push",
      everyMs: 0,
      run: async () => {
        running += 1;
        most = Math.max(most, running);
        await new Promise((resolve) => setTimeout(resolve, 200));
        running -= 1;
      },
    });
    try {
      await withSettings({ background_jobs: "1" }, async () => {
        const [x, y] = await Promise.all([jobs.tick(), jobs.tick()]);
        ok(most === 1 && x.ran.length + y.ran.length === 1, `overlapped: ${JSON.stringify([x, y])}`);
        // Another replica holds it now: this one must not run it.
        await db.jobLease.update({ where: { name: "push" }, data: { lockedBy: "elsewhere", lockedUntil: new Date(Date.now() + 60_000) } });
        ok((await jobs.tick()).ran.length === 0, "ran a job another replica holds");
      });
    } finally {
      jobs.SCHEDULED_JOBS.splice(0, jobs.SCHEDULED_JOBS.length, ...original);
      await db.jobLease.deleteMany({ where: { name: "push" } });
    }
  });

  await check("scheduler: a holder can renew its lease, nobody else can, and an expired one is up for grabs", async () => {
    const name = `probe-renew-${stamp}`;
    const t0 = new Date();
    ok(await scheduled.claimJob(name, 0, "slow", t0), "the first claim failed");
    // Nine minutes in, the slow holder renews; at eleven, the lease still holds.
    const nine = new Date(t0.getTime() + 9 * 60_000);
    ok(await scheduled.extendJob(name, "slow", nine), "the holder could not renew");
    ok(!(await scheduled.extendJob(name, "thief", nine)), "a non-holder renewed it");
    const eleven = new Date(t0.getTime() + 11 * 60_000);
    ok(!(await scheduled.claimJob(name, 0, "other", eleven)), "claimed out from under a holder that renewed");
    // Twenty minutes with no renewal: the holder is gone, and the lease is free.
    const twenty = new Date(t0.getTime() + 20 * 60_000);
    ok(!(await scheduled.extendJob(name, "slow", twenty)), "an expired lease was renewed");
    ok(await scheduled.claimJob(name, 0, "other", twenty), "an expired lease could not be claimed");
    await db.jobLease.delete({ where: { name } });
  });

  await check("scheduler: ten claimants at once, one winner", async () => {
    const name = `probe-race-${stamp}`;
    const wins = await Promise.all(Array.from({ length: 10 }, (_, i) => scheduled.claimJob(name, 60_000, `r${i}`)));
    ok(wins.filter(Boolean).length === 1, `${wins.filter(Boolean).length} winners`);
    await db.jobLease.delete({ where: { name } });
  });

  // --- Imports ----------------------------------------------------------------

  await check("import: a file that names another account's ids creates copies and never touches the originals", async () => {
    const victim = await person("victim");
    const company = await pipeline.createCompany(victim.id, { name: `Victim Co ${stamp}` });
    const app = await pipeline.createApplication(victim.id, { company: `Victim Co ${stamp}`, roleTitle: "Victim role" });
    const file = await transfer.exportWorkspace(victim.id);
    // The attacker imports the victim's file into their own workspace.
    const attacker = await person("attacker");
    const before = JSON.stringify(await db.application.findUnique({ where: { id: app.id } }));
    const report = await transfer.importWorkspace(attacker.id, file);
    ok(report.created.applications >= 1, JSON.stringify(report.created));
    ok(JSON.stringify(await db.application.findUnique({ where: { id: app.id } })) === before, "the original application changed");
    const copies = await db.application.findMany({ where: { userId: attacker.id }, include: { company: true } });
    ok(copies.length >= 1 && copies.every((row) => row.id !== app.id && row.company.userId === attacker.id), "a copy points at the victim's rows");
    ok(copies.every((row) => row.companyId !== company.id), "a copy reused the victim's company");
    ok((await db.application.count({ where: { userId: victim.id } })) === 1, "the victim's workspace grew");
  });

  await check("import: a file that is not an export, or from another version, is refused before anything is written", async () => {
    const c = await person("badfile");
    await refuses(transfer.importWorkspace(c.id, { hello: "world" }), /not a Hired export/);
    await refuses(transfer.importWorkspace(c.id, { application: "hired", version: 999 }), /version/);
    await refuses(transfer.importWorkspace(c.id, null), /not a Hired export/);
    ok((await db.company.count({ where: { userId: c.id } })) === 0, "a refused file wrote something");
  });

  await check("import: a spreadsheet past the free plan's cap says so, without leaving half of it behind", async () => {
    const c = await person("sheetcap");
    const csv = ["Company,Title,Status", "One Co,Role one,Applied", "Two Co,Role two,Applied", "Three Co,Role three,Applied"].join("\n");
    await withSettings({ plan_limits: "1", plan_free_applications: "2" }, async () => {
      let message = "";
      let report = null;
      try {
        report = await spreadsheet.importSpreadsheet(c.id, { text: csv });
      } catch (error) {
        message = error.message;
      }
      const landed = await db.application.count({ where: { userId: c.id } });
      ok(landed <= 2, `${landed} applications landed past a cap of two`);
      ok(/free plan/.test(message) || JSON.stringify(report ?? {}).includes("free plan"), `the cap was not named: ${message || JSON.stringify(report).slice(0, 300)}`);
    });
  });

  await check("import: the sample workspace on a full free plan refuses up front instead of loading half", async () => {
    const c = await person("samplecap");
    await withSettings({ plan_limits: "1", plan_free_applications: "1" }, async () => {
      await refuses(sample.loadSampleWorkspace(c.id), /free plan/);
    });
    ok((await db.application.count({ where: { userId: c.id } })) === 0, "half a sample was left behind");
    ok((await db.sampleLoad.count({ where: { userId: c.id } })) === 0, "a sample load was recorded for a refused sample");
  });

  // --- Unsubscribing from a digest ----------------------------------------------

  await check("unsubscribe: a signed link stops exactly one mail for exactly one person", async () => {
    const a = await person("unsub-a", { profile: { create: { weeklyDigest: true, dailyNudge: true } } });
    const b = await person("unsub-b", { profile: { create: { weeklyDigest: true } } });
    await withSettings({ public_url: "https://probe.invalid" }, async () => {
      const settings = await settingsLib.getSettings();
      const links = await emailLib.digestLinks(a.id, "weekly", settings);
      ok(links.unsubscribe && links.oneClick && links.preferences, `missing links: ${JSON.stringify(links)}`);
      const token = links.oneClick.split("/").pop();
      ok(links.unsubscribe.endsWith(`/unsubscribe/${token}`), "the page and the one-click address carry different tokens");

      // A mail client's one-click POST: no cookie, no page, a 2xx.
      const post = (value, body) =>
        unsubscribeRoute.POST(
          new Request(`https://probe.invalid/api/unsubscribe/${value}`, {
            method: "POST",
            headers: { "content-type": "application/x-www-form-urlencoded" },
            body,
          }),
          { params: Promise.resolve({ token: value }) },
        );
      const res = await post(token, "List-Unsubscribe=One-Click");
      ok(res.status === 200, `one-click answered ${res.status}`);
      const after = await db.profile.findUnique({ where: { userId: a.id } });
      ok(after.weeklyDigest === false && after.dailyNudge === true, "it stopped the wrong mail, or not the right one");
      ok((await db.profile.findUnique({ where: { userId: b.id } })).weeklyDigest === true, "it reached another account");

      // The page's own button is sent back to the page.
      const fromPage = await post(token, "from=page");
      ok(fromPage.status === 303 && fromPage.headers.get("location") === `/unsubscribe/${token}?done=1`, `page post: ${fromPage.status} ${fromPage.headers.get("location")}`);

      // A forged or edited token does nothing and says nothing.
      const forged = emailLinks.unsubscribeToken("not-this-instance", b.id, "weekly");
      ok((await post(forged, "List-Unsubscribe=One-Click")).status === 404, "a token signed elsewhere was honoured");
      ok((await db.profile.findUnique({ where: { userId: b.id } })).weeklyDigest === true, "a forged token stopped a mail");
    });
  });

  await check("unsubscribe: no public URL means no links, rather than links to nowhere", async () => {
    const a = await person("unsub-c");
    await withSettings({ public_url: "" }, async () => {
      const links = await emailLib.digestLinks(a.id, "nudge", await settingsLib.getSettings());
      ok(Object.keys(links).length === 0, JSON.stringify(links));
    });
  });

  // --- Error reporting --------------------------------------------------------

  await check("errors: the health address answers ok with no sign-in and names nothing", async () => {
    const res = await health.GET();
    const body = await res.json();
    ok(res.status === 200 && body.status === "ok", JSON.stringify(body));
    ok(Object.keys(body).sort().join() === "ms,status", `it said more than it should: ${Object.keys(body)}`);
  });

  await check("errors: an uncaught request error is recorded under its route pattern, never its address", async () => {
    const { onRequestError } = await load("instrumentation.ts");
    // Next sets this in the server; the hook only records from the Node runtime.
    const runtime = process.env.NEXT_RUNTIME;
    process.env.NEXT_RUNTIME = "nodejs";
    const since = new Date();
    const error = Object.assign(new Error("probe render failure"), { digest: "123" });
    await onRequestError(error, { method: "GET", path: `/applications/${stamp}?q=secret` }, { routerKind: "App Router", routePath: "/applications/[id]", routeType: "render" });
    if (runtime === undefined) delete process.env.NEXT_RUNTIME;
    else process.env.NEXT_RUNTIME = runtime;
    const events = await eventsSince(since, "app");
    ok(events.length === 1 && /probe render failure/.test(events[0].message), `${events.length} app events`);
    ok(events[0].detail.startsWith("GET /applications/[id]") && !events[0].detail.includes(stamp), events[0].detail);
  });

  await check("errors: every recorded source can be filtered on by admin_recent_errors", async () => {
    const used = await db.systemEvent.findMany({ distinct: ["source"], select: { source: true } });
    const known = new Set(system.SYSTEM_EVENT_SOURCES);
    const unknown = used.map((row) => row.source).filter((source) => !known.has(source));
    ok(unknown.length === 0, `recorded but not filterable: ${unknown.join(", ")}`);
  });

  await check("errors: recording never throws, even with nothing sensible to record", async () => {
    await system.recordSystemEvent({ source: "app", message: "x".repeat(10_000), detail: "y".repeat(10_000) });
    const [row] = await db.systemEvent.findMany({ where: { source: "app" }, orderBy: { createdAt: "desc" }, take: 1 });
    ok(row.message.length <= 300 && row.detail.length <= 300, "an event was stored past its limit");
  });

  await check("free tools: a one-column resume PDF is read in order and checked", async () => {
    const lines = [
      "Jordan Probe",
      "Experience",
      "Acme Corp",
      "Operations Lead, Jan 2021 - Present",
      "- Led a team of six that cut onboarding time from ten days to four",
      "- Built the weekly reporting the leadership team runs on",
      "Education",
      "State University, BA Economics, 2018",
      "Skills",
      "Operations, Reporting, Hiring",
    ];
    const res = await free("resume-pdf", pdfOf(lines.map((line, index) => [72, 720 - index * 14, line])), "application/pdf");
    ok(res.status === 200, `${res.status} ${JSON.stringify(res.body).slice(0, 200)}`);
    ok(res.body.pdf?.layout === "one column" && res.body.pdf.pages === 1, JSON.stringify(res.body.pdf));
    ok(res.body.read.roles.length >= 1, `no roles read: ${JSON.stringify(res.body.read)}`);
  });

  await check("free tools: a two-column PDF is named as scrambled, not parsed", async () => {
    const runs = [];
    for (let index = 0; index < 18; index++) {
      runs.push([60, 720 - index * 14, `Body line ${index} about the work that was done here`]);
      runs.push([400, 720 - index * 14, `Sidebar skill ${index}`]);
    }
    const res = await free("resume-pdf", pdfOf(runs), "application/pdf");
    ok(res.status === 200 && res.body.pdf?.layout === "columns", JSON.stringify(res.body).slice(0, 300));
    ok(res.body.read.roles.length === 0, "a scrambled PDF was parsed anyway");
  });

  await check("free tools: a file that is not a PDF is refused before it is read", async () => {
    const res = await free("resume-pdf", new TextEncoder().encode("hello, this is not a pdf at all"), "application/pdf");
    ok(res.status === 400 && /isn't a PDF/.test(res.body.error), JSON.stringify(res.body));
  });

  await check("inbox: unread mail is a row whose first verb asks the assistant, counted in full", async () => {
    const c = await person("inboxmail");
    const now = Date.now();
    await db.mailToRead.createMany({
      data: Array.from({ length: 7 }, (_, index) => ({
        userId: c.id,
        threadId: `probe-thread-${index}`,
        subject: `Re: your application ${index}`,
        from: "people@acme.invalid",
        at: new Date(now - index * 60_000),
        company: "Acme",
        why: "Mail from a company on the board.",
      })),
    });
    const inbox = await inboxLib.actionInbox(c.id);
    const mail = inbox.items.filter((item) => item.kind === "mail");
    ok(mail.length === inboxLib.INBOX_MAIL_LIMIT, `${mail.length} mail rows`);
    ok(inbox.counts.mail === 7, `counted ${inbox.counts.mail}`);
    ok(mail[0].primary.verb === "ask" && mail[0].ask.length > 0, JSON.stringify(mail[0].primary));
    ok(/2 more to read/.test(mail[mail.length - 1].detail), mail[mail.length - 1].detail);
    ok(inbox.items.filter((item) => item.kind !== "mail").every((item) => item.ask === ""), "a non-ask row carried words to say");
  });

  await check("plans: the jobs feed and push are paid features, and a free feed says why it is empty", async () => {
    const c = await person("feedplan");
    await withSettings({ plan_limits: "1" }, async () => {
      ok((await planLib.planAllows(c.id, "jobsFeed")) === false, "free plan allowed the feed");
      ok((await planLib.planAllows(c.id, "push")) === false, "free plan allowed push");
      const list = await feedLib.listFeed(c.id);
      ok(/paid plan/.test(list.note), list.note);
    });
    ok((await planLib.planAllows(c.id, "jobsFeed")) === true, "limits off still refused the feed");
  });
} finally {
  await db.user.deleteMany({ where: { id: { in: made } } });
  await db.oAuthClient.deleteMany({ where: { name: { startsWith: "Probe " } } });
  await db.$disconnect();
}

if (quiet) {
  console.error = quiet.error;
  console.log = quiet.log;
}
for (const failure of failures) console.error(`FAIL ${failure}`);
console.log(`${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
