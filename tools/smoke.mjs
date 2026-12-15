/**
 * The screens, opened in a real browser against a real build.
 *
 *   npm run build
 *   DATABASE_URL=postgresql://…/hired_probe npm run smoke
 *
 * typecheck, check and probe never render a page. This does: it starts the
 * production build (`next start`) on a spare port, signs in through the login
 * form as a throwaway account, and opens every main screen at desktop and phone
 * widths. A screen fails if it answers 4xx/5xx, shows the error boundary
 * ("This screen didn't load"), or throws in the browser. It also fails a screen
 * that is wider than a phone (anything pushing past the right edge at 390px),
 * and one with a button, link or field a screen reader cannot name (an icon
 * with no aria-label, a box with only a placeholder). It also hits the MCP
 * endpoint, the REST API and a published resume, which are the three ways in
 * that are not a signed-in browser.
 *
 * Part of the gate in CLAUDE.md, and run LOCALLY: it needs a database and a
 * browser, both of which the machine you build on already has. Never in CI —
 * see "Builds cost money".
 *
 * Like the probe, it refuses a database whose name does not contain "probe" or
 * "smoke", because it creates an account (@smoke.invalid) and deletes it in
 * `finally`, cascading everything it made. Migrations must already be applied.
 *
 * The browser is the one PDF export uses (src/lib/pdf.ts finds it), or
 * SMOKE_CHROMIUM / PDF_CHROMIUM_PATH. `--headed` shows it; `--only=<path>`
 * opens one screen; `--dev` runs `next dev` instead, for React's full error
 * messages when a screen fails.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import { chromium } from "playwright-core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dbName = new URL(process.env.DATABASE_URL ?? "postgresql://x/none").pathname.slice(1);
if (!/probe|smoke/.test(dbName)) {
  console.error(`Refusing to run against "${dbName}": the smoke test only touches a database whose name contains "probe" or "smoke".`);
  process.exit(2);
}
const dev = process.argv.includes("--dev");
if (!dev && !existsSync(path.join(root, ".next", "BUILD_ID"))) {
  console.error("No production build. Run `npm run build` first.");
  process.exit(2);
}

const only = process.argv.find((arg) => arg.startsWith("--only="))?.slice(7);
const headed = process.argv.includes("--headed");

const jiti = createJiti(import.meta.url, { alias: { "@": path.join(root, "src") }, interopDefault: true });
const load = (file) => jiti.import(path.join(root, "src/lib", file));
const { db } = await load("db.ts");
const { hashPassword } = await load("auth.ts");
const { chromiumPath } = await load("pdf.ts");
const resumes = await load("data/resumes.ts");
const pipeline = await load("data/pipeline.ts");

const executablePath =
  process.env.SMOKE_CHROMIUM ||
  chromiumPath() ||
  ["/opt/pw-browsers/chromium", "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome"].find((p) => existsSync(p));
if (!executablePath) {
  console.error("No Chromium found. Set SMOKE_CHROMIUM to a chrome binary.");
  process.exit(2);
}

async function freePort() {
  return new Promise((resolve) => {
    const server = createServer();
    server.listen(0, () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

const port = await freePort();
const base = `http://localhost:${port}`;
const stamp = Date.now().toString(36);
const email = `smoke-${stamp}@smoke.invalid`;
const password = `smoke-${stamp}-password`;

const failures = [];
let passed = 0;
const fail = (what, why) => failures.push(`${what}: ${why}`);

/**
 * Runs in the page. What a phone or a screen reader would trip on: the page
 * scrolling sideways, a control with no name, a field with no label. Hidden
 * and aria-hidden elements (Radix's native mirrors of its own controls) are
 * skipped, because nobody reaches them.
 */
function readability(phone) {
  const found = [];
  const shown = (el) => {
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== "hidden" && !el.closest("[aria-hidden=true]");
  };
  const width = document.documentElement.clientWidth;
  if (phone && document.documentElement.scrollWidth > width + 1) {
    found.push(`the page is ${document.documentElement.scrollWidth}px wide on a ${width}px screen`);
  }
  const named = (el) =>
    el.getAttribute("aria-label")?.trim() ||
    el.getAttribute("aria-labelledby") ||
    el.textContent?.trim() ||
    el.getAttribute("title")?.trim() ||
    el.querySelector("img[alt]:not([alt=''])") ||
    el.labels?.length;
  for (const el of document.querySelectorAll("button, a[href], [role=button], [role=switch], [role=combobox], [role=tab]")) {
    if (shown(el) && !named(el)) {
      const icon = el.querySelector("svg")?.getAttribute("class")?.split(" ").find((c) => c.startsWith("lucide-"));
      found.push(`a ${el.tagName.toLowerCase()} with no name${icon ? ` (${icon})` : ""}`);
    }
  }
  for (const el of document.querySelectorAll("input:not([type=hidden]), textarea, select")) {
    if (!shown(el) || el.tabIndex < 0) continue;
    if (!el.labels?.length && !el.getAttribute("aria-label") && !el.getAttribute("aria-labelledby")) {
      found.push(`a field with no label${el.placeholder ? ` ("${el.placeholder.slice(0, 40)}")` : ""}`);
    }
  }
  return found;
}

let server;
let browser;
let serverLog = "";
let userId;
try {
  // The account: an admin, so the admin screens are covered too, with the
  // tour already seen so its dialog does not cover every screenshot.
  const user = await db.user.create({
    data: { email, name: "Smoke Test", passwordHash: hashPassword(password), role: "ADMIN", isActive: true, emailProvenAt: new Date() },
  });
  userId = user.id;
  // A stored zone, so the first screen does not seed one and refresh itself mid-run.
  await db.profile.upsert({ where: { userId }, create: { userId, tourSeenAt: new Date(), timeZone: "America/Los_Angeles" }, update: { tourSeenAt: new Date(), timeZone: "America/Los_Angeles" } });
  const application = await pipeline.createApplication(userId, { company: "Smoke Co", roleTitle: "Smoke Engineer", stage: "APPLIED" });
  const contact = await pipeline.createContact(userId, { name: "Sam Smoke" });
  const resume = await resumes.createResume(userId, {
    name: "Smoke resume",
    data: { header: { name: "Sam Smoke" }, sections: [{ kind: "summary", text: "Checks every screen." }] },
  });
  const published = await resumes.publishResume(userId, resume.id);
  const connection = await db.mcpConnection.create({
    data: { userId, name: "Smoke", client: "other", token: `rsm_smoke${stamp}${"0".repeat(40)}`.slice(0, 68), scope: "FULL" },
  });

  server = spawn(path.join(root, "node_modules", ".bin", "next"), [dev ? "dev" : "start", "-p", String(port)], {
    cwd: root,
    env: { ...process.env, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout.on("data", (chunk) => (serverLog += chunk));
  server.stderr.on("data", (chunk) => (serverLog += chunk));
  const deadline = Date.now() + (dev ? 240_000 : 60_000);
  for (;;) {
    try {
      const response = await fetch(`${base}/login`);
      if (response.ok) break;
    } catch {}
    if (Date.now() > deadline) throw new Error(`The server did not start:\n${serverLog.slice(-2000)}`);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  // --- The three doors that are not a signed-in browser --------------------
  {
    const response = await fetch(`${base}/api/mcp/${connection.token}`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    const body = await response.json().catch(() => ({}));
    if (response.ok && body.result?.tools?.length > 50) passed += 1;
    else fail("MCP tools/list", `${response.status} ${JSON.stringify(body).slice(0, 200)}`);
  }
  {
    const response = await fetch(`${base}/api/v1/applications`, { headers: { authorization: `Bearer ${connection.token}` } });
    const body = await response.json().catch(() => ({}));
    if (response.ok && JSON.stringify(body).includes("Smoke Engineer")) passed += 1;
    else fail("REST /api/v1/applications", `${response.status} ${JSON.stringify(body).slice(0, 200)}`);
    const refused = await fetch(`${base}/api/v1/applications`);
    if (refused.status === 401) passed += 1;
    else fail("REST without a token", `answered ${refused.status}`);
  }
  {
    const response = await fetch(`${base}/r/${published.slug}`);
    const html = await response.text();
    if (response.ok && html.includes("Sam Smoke")) passed += 1;
    else fail("published resume", `${response.status}`);
  }

  // --- The screens ----------------------------------------------------------
  browser = await chromium.launch({ executablePath, headless: !headed, args: ["--no-sandbox"] });
  const screens = [
    "/",
    "/applications",
    `/applications/${application.id}`,
    `/applications/${application.id}/apply`,
    `/applications/${application.id}/interview`,
    "/tasks",
    "/crm",
    `/crm/companies/${application.company.id}`,
    `/crm/contacts/${contact.id}`,
    "/me",
    "/me?tab=resumes",
    "/me?tab=notes",
    "/me?tab=extras",
    `/resumes/${resume.id}`,
    `/print/${resume.id}`,
    "/analytics",
    "/archive",
    "/settings",
    "/settings?tab=account",
    "/settings?tab=pipeline",
    "/settings?tab=connections",
    "/settings/admin",
  ].filter((screen) => !only || screen === only);

  for (const viewport of [
    { name: "desktop", width: 1280, height: 860 },
    { name: "phone", width: 390, height: 844, isMobile: true, hasTouch: true },
    // German runs the longest of the four languages, so it is the one that
    // finds a translated label pushing a phone screen sideways.
    { name: "phone de", width: 390, height: 844, isMobile: true, hasTouch: true, language: "de" },
  ]) {
    await db.profile.update({ where: { userId }, data: { language: viewport.language ?? "" } });
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      isMobile: viewport.isMobile,
      hasTouch: viewport.hasTouch,
    });
    const page = await context.newPage();
    await page.goto(`${base}/login`);
    await page.fill("input[type=email]", email);
    await page.fill("input[type=password]", password);
    await Promise.all([page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: dev ? 120_000 : 20_000 }), page.click("button[type=submit]")]);

    for (const screen of screens) {
      const label = `${viewport.name} ${screen}`;
      const errors = [];
      const onError = (error) => errors.push(`${error.message}\n${(error.stack ?? "").split("\n").slice(1, 5).join("\n")}`);
      page.on("pageerror", onError);
      try {
        const response = await page.goto(`${base}${screen}`, { waitUntil: "load", timeout: dev ? 180_000 : 30_000 });
        await page.waitForTimeout(400);
        const status = response?.status() ?? 0;
        const boundary = await page.getByText(/This screen didn't load|Dieser Bildschirm wurde nicht geladen/).count();
        // A 404 page is a screen that does not exist any more: the list here is wrong.
        // Matched on the two not-found pages' own copy. A bare /404/ matched
        // any number on the page, the throwaway token in Settings included,
        // and missed the in-app page, which never prints the code.
        const missing = await page.getByText(/Nothing at this address|Unter dieser Adresse ist nichts|That page doesn.t exist|could not be found/i).count();
        // The print page is a sheet of US Letter on purpose; only its names are checked.
        const unreadable = await page.evaluate(readability, viewport.name === "phone" && !screen.startsWith("/print/"));
        if (status >= 400) fail(label, `answered ${status}`);
        else if (boundary > 0) fail(label, `showed the error boundary${errors.length ? `: ${errors[0].slice(0, 800)}` : ""}`);
        else if (missing > 0 && status === 200 && screen !== "/") fail(label, "rendered a not-found page");
        else if (errors.length > 0) fail(label, `threw in the browser: ${errors[0].slice(0, 800)}`);
        else if (unreadable.length > 0) fail(label, unreadable.slice(0, 5).join("; "));
        else passed += 1;
      } catch (error) {
        fail(label, error instanceof Error ? error.message.split("\n")[0] : String(error));
      } finally {
        page.off("pageerror", onError);
      }
    }
    await context.close();
  }
} finally {
  await browser?.close().catch(() => {});
  server?.kill("SIGTERM");
  if (userId) await db.user.deleteMany({ where: { id: userId } });
  await db.$disconnect();
}

for (const failure of failures) console.error(`FAIL ${failure}`);
if (failures.length) {
  // What the server said, which is usually the actual error behind a boundary.
  const errors = serverLog.split("\n").filter((line) => /error|Error|⨯/.test(line));
  if (errors.length) console.error(`\nThe server's errors:\n${errors.slice(-15).join("\n")}`);
}
console.log(`${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
