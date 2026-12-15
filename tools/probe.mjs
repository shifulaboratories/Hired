/**
 * The guarantees only a real database can show, run against one.
 *
 *   DATABASE_URL=postgresql://…/hired_probe npm run probe
 *
 * tools/rules.test.mjs pins the pure rules. This pins what their CALLERS do
 * with them: that every read of an archived application leaves it out, that
 * one person's queued proposal cannot write another person's row, that a save
 * from a stale editor is refused, that parallel appends all land. Each of
 * those has broken once with every pure rule still correct.
 *
 * It REFUSES any database whose name does not contain "probe", because it
 * creates and deletes accounts. Run `npx prisma migrate deploy` against that
 * database first. Every account it makes is @probe.invalid and is deleted in
 * `finally`, cascading everything it owned.
 *
 * Run it when src/lib/data/, src/lib/mcp/ or prisma/ changes. It is part of the
 * gate in CLAUDE.md.
 */
import { createJiti } from "jiti";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dbName = new URL(process.env.DATABASE_URL ?? "postgresql://x/none").pathname.slice(1);
if (!dbName.includes("probe")) {
  console.error(`Refusing to run against "${dbName}": the probe only touches a database whose name contains "probe".`);
  process.exit(2);
}

const jiti = createJiti(import.meta.url, { alias: { "@": path.join(root, "src") }, interopDefault: true });
const load = (file) => jiti.import(path.join(root, "src/lib", file));

const { db } = await load("db.ts");
const me = await load("data/me.ts");
const resumes = await load("data/resumes.ts");
const pipeline = await load("data/pipeline.ts");
const archive = await load("data/archive.ts");
const offers = await load("data/offers.ts");
const letters = await load("data/letters.ts");
const proposals = await load("data/proposals.ts");
const share = await load("data/pipeline-share.ts");
const views = await load("data/views.ts");
const analytics = await load("data/analytics.ts");
const revisions = await load("data/revisions.ts");
const store = await load("data/revision-store.ts");
const waitlist = await load("data/waitlist.ts");
const interviews = await load("data/interviews.ts");
const tagsData = await load("data/tags.ts");
const transfer = await load("data/transfer.ts");
const referrals = await load("data/referrals.ts");
const transferables = await load("data/transferables.ts");
const answers = await load("data/answers.ts");
const extension = await load("data/extension.ts");
const scheduled = await load("data/scheduled.ts");
const readiness = await load("data/readiness.ts");
const inbox = await load("data/inbox.ts");
const apply = await load("data/apply.ts");
const settingsLib = await load("settings.ts");
const feedData = await load("data/feed.ts");
const planData = await load("data/search-plan.ts");
const salaryData = await load("data/salary-picture.ts");
const { tools } = await load("mcp/tools.ts");
const tool = (name) => {
  const found = tools.find((t) => t.name === name);
  if (!found) throw new Error(`no tool called ${name}`);
  return (user, args) =>
    found.handler(args, { userId: user.id, user, connectionId: "probe", connectionName: "Probe", scope: "FULL", baseUrl: "http://probe.invalid" });
};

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
async function person(label) {
  const user = await db.user.create({
    data: { email: `${label}-${stamp}@probe.invalid`, name: `Probe ${label}`, passwordHash: "x", isActive: true },
  });
  made.push(user.id);
  return user;
}
const MCP = { writtenBy: "mcp", connectionId: "probe", connectionName: "Probe", tool: "probe" };

try {
  const a = await person("a");
  const b = await person("b");

  // --- Writes that used to lose a document --------------------------------
  const resume = await resumes.createResume(a.id, {
    name: "Acme — Product Lead",
    data: { header: { name: "Sam Probe" }, sections: [{ kind: "summary", text: "Original" }] },
  });

  await check("a malformed resume write is refused and the document survives", async () => {
    await refuses(resumes.updateResume(a.id, resume.id, { data: { sections: [{ kind: "nope" }] } }), /sections\[0\]\.kind/);
    const after = await resumes.getResume(a.id, resume.id);
    ok(after.doc.sections[0]?.text === "Original", "the document changed");
  });

  await check("a stale editor save is refused once an assistant has written", async () => {
    const loaded = (await db.resume.findUnique({ where: { id: resume.id } })).updatedAt;
    await new Promise((r) => setTimeout(r, 5));
    await resumes.updateResume(a.id, resume.id, { data: { sections: [{ kind: "summary", text: "From the assistant" }] } }, MCP);
    await refuses(
      resumes.updateResume(a.id, resume.id, { data: { sections: [{ kind: "summary", text: "Stale tab" }] } }, undefined, { expectedUpdatedAt: loaded }),
      /changed since it was opened/,
    );
    const after = await resumes.getResume(a.id, resume.id);
    ok(after.doc.sections[0].text === "From the assistant", "the stale save landed");
  });

  await check("publishing keeps the version, so the editor's next save is not refused", async () => {
    const before = (await db.resume.findUnique({ where: { id: resume.id } })).updatedAt;
    const published = await resumes.publishResume(a.id, resume.id);
    ok(published.updatedAt.getTime() === before.getTime(), "publish bumped updatedAt");
    ok(!published.slug.includes("acme"), "the slug carries the private document name");
  });

  await check("a suspended owner's published resume stops serving, and comes back", async () => {
    const slug = (await db.resume.findUnique({ where: { id: resume.id } })).slug;
    ok(await resumes.getResumeBySlug(slug), "not served while active");
    await db.user.update({ where: { id: a.id }, data: { isActive: false } });
    ok((await resumes.getResumeBySlug(slug)) === null, "served while suspended");
    await db.user.update({ where: { id: a.id }, data: { isActive: true } });
    ok(await resumes.getResumeBySlug(slug), "not served after reactivation");
  });

  await check("the published resume as JSON: what the page shows, hidden sections left out, nothing about the owner", async () => {
    const slug = (await db.resume.findUnique({ where: { id: resume.id } })).slug;
    await resumes.updateResume(a.id, resume.id, {
      data: {
        header: { name: "Ana Reyes", title: "Support lead", email: "ana@example.com" },
        sections: [
          { kind: "summary", heading: "Summary", text: "Eight years answering customers." },
          { kind: "summary", heading: "Private", text: "Salary floor 90k", visible: false },
        ],
      },
    });
    const route = await jiti.import(path.join(root, "src/app/r/[slug]/resume.json/route.ts"));
    const get = async (s) => route.GET(new Request(`https://hired.test/r/${s}/resume.json`), { params: Promise.resolve({ slug: s }) });
    const res = await get(slug);
    const body = await res.json();
    ok(res.status === 200 && body.format === "hired-resume" && body.version === 1, `status ${res.status}`);
    ok(body.doc.header.name === "Ana Reyes" && /Eight years/.test(body.text), "the document or its text is missing");
    ok(!JSON.stringify(body).includes("Salary floor") && body.doc.sections.length === 1, "a hidden section was served");
    ok(!/userId|"photo"|"name":"[^"]*acme/i.test(JSON.stringify(body)) && !("photo" in body), "something about the owner was served");
    ok(res.headers.get("x-robots-tag")?.includes("noindex"), "the JSON can be indexed");
    ok((await get("no-such-slug")).status === 404, "an unknown slug didn't 404");
    await db.user.update({ where: { id: a.id }, data: { isActive: false } });
    ok((await get(slug)).status === 404, "a suspended owner's resume was served as JSON");
    await db.user.update({ where: { id: a.id }, data: { isActive: true } });
  });

  const role = await me.createRole(a.id, { company: "Acme", title: "Lead", background: "- Started here\n" });

  await check("three appends at once all land", async () => {
    await Promise.all(["- One", "- Two", "- Three"].map((text) => me.appendToRoleBackground(a.id, role.id, text, undefined, MCP)));
    const after = await me.getRole(a.id, role.id);
    for (const text of ["One", "Two", "Three"]) ok(after.background.includes(text), `lost "${text}"`);
  });

  await check("a heading written only if it is not already the last one, under the lock", async () => {
    await Promise.all(["- Win A", "- Win B"].map((text) =>
      me.appendToRoleBackground(a.id, role.id, text, "October 2026", MCP, { headingIfNew: true })));
    const after = await me.getRole(a.id, role.id);
    ok((after.background.match(/^## October 2026$/gm) ?? []).length === 1, "two headings for one month");
  });

  await check("an assistant's write gets its own version beside the editor's", async () => {
    await me.updateRole(a.id, role.id, { summary: "typed in the app" });
    await me.updateRole(a.id, role.id, { summary: "written by an assistant" }, MCP);
    const rows = await db.revision.findMany({ where: { recordId: role.id }, orderBy: { createdAt: "desc" } });
    ok(rows.some((row) => row.writtenBy === "mcp"), "no assistant version");
    ok(rows.some((row) => row.writtenBy === "app"), "no app version");
  });

  await check("the change log offers undo only for versioned writes to records that exist", async () => {
    await store.recordWrite({ userId: a.id, connectionId: "probe", connectionName: "Probe", tool: "update_role", summary: "x", recordId: role.id, versioned: true });
    await store.recordWrite({ userId: a.id, connectionId: "probe", connectionName: "Probe", tool: "export_resume_pdf", summary: "x", recordId: resume.id, versioned: false });
    const changes = await revisions.listChanges(a.id);
    ok(changes.find((row) => row.tool === "update_role")?.undoable === true, "versioned role write not undoable");
    ok(changes.find((row) => row.tool === "export_resume_pdf")?.undoable === false, "an export is offered as undoable");
    const doomed = await me.createRole(a.id, { company: "Gone", title: "Temp", background: "" });
    await me.updateRole(a.id, doomed.id, { summary: "x" }, MCP);
    await store.recordWrite({ userId: a.id, connectionId: "probe", connectionName: "Probe", tool: "update_role", summary: "x", recordId: doomed.id, versioned: true });
    await me.deleteRole(a.id, doomed.id);
    const later = await revisions.listChanges(a.id);
    ok(later.filter((row) => row.recordId === doomed.id).every((row) => row.undoable === false), "a deleted role is offered as undoable");
  });

  // --- Capture and companies ------------------------------------------------
  await check("the same job is not put on the board twice", async () => {
    const first = await pipeline.createApplicationIfNew(a.id, { company: "Globex", roleTitle: "Staff PM", stage: "WISHLIST" });
    const second = await pipeline.createApplicationIfNew(a.id, { company: "globex", roleTitle: "staff pm", stage: "WISHLIST" });
    ok(first.created && !second.created && second.existingId === first.application.id, "a duplicate was created");
  });

  await check("readiness dots read only the asker's own applications, letters and referrals", async () => {
    const job = await pipeline.createApplication(a.id, { company: "Readyco", roleTitle: "PM", stage: "APPLIED" });
    await letters.createLetter(a.id, { kind: "COVER_LETTER", applicationId: job.id, body: "Hi" });
    const mine = (await readiness.readinessByApplication(a.id, [job.id])).get(job.id);
    ok(mine?.letter === true && mine.referral === false, `own readiness: ${JSON.stringify(mine)}`);
    const theirs = await readiness.readinessByApplication(b.id, [job.id]);
    ok(theirs.size === 0, "another person read readiness for an application that is not theirs");
    await archive.archiveRecords(a.id, "application", [job.id]);
    ok((await readiness.readinessByApplication(a.id, [job.id])).size === 0, "an archived application still has dots");
  });

  await check("a guessed website never replaces one on file", async () => {
    await pipeline.upsertCompanyByName(a.id, "Initech", { website: "initech.com" });
    const again = await pipeline.upsertCompanyByName(a.id, "Initech", { website: "greenhouse.io" });
    ok(again.website === "initech.com", `website became ${again.website}`);
  });

  // --- Tenancy ----------------------------------------------------------------
  const apps = await pipeline.createApplicationIfNew(a.id, { company: "Hooli", roleTitle: "Director", stage: "APPLIED" });
  const appId = apps.application.id;

  await check("one person's proposal cannot move another person's application", async () => {
    const queued = await proposals.proposeChanges(b.id, [
      { kind: "MOVE_STAGE", summary: "move it", payload: { applicationId: appId, stage: "LOST" } },
    ]);
    const id = queued.queued[0]?.id;
    if (id) await refuses(proposals.acceptProposal(b.id, id));
    const row = await db.application.findUnique({ where: { id: appId } });
    ok(row.stage === "APPLIED", "another account moved this application");
  });

  // --- Archive ----------------------------------------------------------------
  await check("an archived application leaves every read", async () => {
    await offers.recordOffer(a.id, appId, { currency: "USD", baseAmount: "200k", respondBy: "2099-01-01" });
    await letters.createLetter(a.id, { kind: "COVER_LETTER", title: "Cover", body: "Hi", applicationId: appId });
    await pipeline.createTask(a.id, { title: "Chase", applicationId: appId, dueAt: "2099-01-01" });
    await share.sharePipeline(a.id, { includeClosed: true });
    const slug = (await share.getPipelineShare(a.id))?.slug;
    await archive.archiveRecords(a.id, "application", [appId]);

    ok(!(await pipeline.listApplications(a.id, { includeClosed: true })).some((row) => row.id === appId), "listApplications");
    ok((await pipeline.getApplication(a.id, appId)) === null, "getApplication");
    ok((await offers.listOffers(a.id)).length === 0, "listOffers");
    ok((await offers.offersDueBy(a.id, new Date("2100-01-01"))).length === 0, "offersDueBy");
    ok((await offers.offersDueBetween(a.id, new Date(), new Date("2100-01-01"))).length === 0, "offersDueBetween");
    ok(!(await letters.listLetters(a.id)).some((row) => row.applicationId === appId), "listLetters");
    const brief = await analytics.morningBrief(a.id, { aheadDays: 365 * 80 });
    ok(!JSON.stringify(brief).includes(appId), "morningBrief");
    if (slug) ok(!JSON.stringify(await share.getSharedPipeline(slug)).includes(appId), "getSharedPipeline");
  });

  await check("deleting a shared saved view takes its link down rather than widening it", async () => {
    const view = await views.saveView(a.id, "Probe view", "stage=APPLIED");
    const shared = await share.sharePipeline(a.id, { savedViewId: view.id });
    await views.deleteSavedView(a.id, view.id);
    ok((await share.getSharedPipeline(shared.slug)) === null, "the link still serves");
  });

  // --- What writers are handed -----------------------------------------------
  await check("search_me says which hits are caveats, and never searches the private profile", async () => {
    const r = await me.createRole(a.id, {
      company: "Vandelay",
      title: "Importer",
      background: "- Grew latex imports by forty percent\n\n## Caveats\n- Tenure was short, have the zeppelin answer ready\n",
    });
    await me.updateProfile(a.id, { background: "POSITIONING: never mention zeppelin anywhere" });
    const hits = await me.searchMe(a.id, "zeppelin");
    const roleHit = hits.find((hit) => hit.id === r.id);
    ok(roleHit?.use === "caveats", `the caveat came back as ${roleHit?.use}`);
    ok(!hits.some((hit) => hit.kind === "profile"), "the profile background was searched");
    const evidence = (await me.searchMe(a.id, "latex imports")).find((hit) => hit.id === r.id);
    ok(evidence?.use === "evidence", `evidence came back as ${evidence?.use}`);
  });

  await check("constraints come from the profile, every role and every project", async () => {
    await me.createProject(a.id, { name: "Side thing", background: "## Rules\n- Never name the client\n" });
    await me.updateProfile(a.id, { background: "## Caveats\n- Do not lead with the gap year\n" });
    const snapshot = await me.getMeSnapshot(a.id);
    ok(snapshot.writingRules.some((row) => row.rule.includes("Never name the client")), "project rule missing");
    ok(snapshot.neverOnADocument.some((row) => row.caveat.includes("gap year")), "profile caveat missing");
    const letter = await letters.letterContext(a.id, { kind: "COVER_LETTER", topic: "zeppelin tenure latex" });
    ok(letter.writingRules.some((row) => row.rule.includes("Never name the client")), "prep_letter has no rules");
    ok(letter.evidence.every((hit) => hit.use === "evidence"), "prep_letter handed over a caveat as evidence");
  });

  await check("a bullet written from a role's evidence traces back to it", async () => {
    const r = await me.createRole(a.id, {
      company: "Kramerica",
      title: "Founder",
      background: "- Shipped the oil bladder prototype to three retail partners in six weeks\n",
    });
    const doc = await resumes.createResume(a.id, {
      name: "Trace",
      data: { sections: [{ kind: "experience", experience: [{ roleId: r.id, company: "Kramerica", title: "Founder",
        bullets: ["Shipped the oil bladder prototype to three retail partners in six weeks", "Raised forty million dollars"] }] }] },
    });
    const trace = await resumes.traceResumeEvidence(a.id, doc.id);
    ok(trace.bullets[0].evidence[0]?.source === "background", "the evidence line was not found");
    ok(trace.unbacked === 1, `unbacked is ${trace.unbacked}`);
  });

  await check("a tailored copy names the base's lines nothing in Me backs", async () => {
    await db.resume.updateMany({ where: { userId: a.id }, data: { isFavorite: false } });
    const base = await resumes.createResume(a.id, {
      name: "Master",
      data: { sections: [{ kind: "experience", experience: [{ company: "Acme", title: "Lead", bullets: ["Delivered $500K for the founder in year one"] }] }] },
    });
    await db.resume.update({ where: { id: base.id }, data: { isFavorite: true } });
    const job = await pipeline.createApplicationIfNew(a.id, { company: "Pendant", roleTitle: "Editor", stage: "WISHLIST" });
    const made = await resumes.createResumeForApplication(a.id, job.application.id, { baseId: base.id });
    ok(made.unbacked.some((row) => row.bullet.includes("$500K")), "the retired claim was not named");
  });

  // --- The pipeline's numbers -------------------------------------------------
  const c = await person("c");
  const old = new Date(Date.now() - 60 * 86_400_000);
  const quietWish = await pipeline.createApplicationIfNew(c.id, { company: "Wishco", roleTitle: "PM", stage: "WISHLIST" });
  const quietApplied = await pipeline.createApplicationIfNew(c.id, { company: "Sentco", roleTitle: "PM", stage: "APPLIED" });
  await db.application.updateMany({ where: { userId: c.id }, data: { createdAt: old, appliedAt: null } });
  await db.application.update({ where: { id: quietApplied.application.id }, data: { appliedAt: old } });
  await db.activity.updateMany({ where: { userId: c.id }, data: { occurredAt: old } });

  await check("an unsent wishlist row is never 'gone quiet' in the brief", async () => {
    const brief = await analytics.morningBrief(c.id, { quietAfterDays: 14 });
    ok(!brief.quiet.some((row) => row.id === quietWish.application.id), "a wishlist row is in quiet");
    ok(brief.quiet.some((row) => row.id === quietApplied.application.id), "a silent applied row is missing");
    ok(!("jobDescription" in (brief.quiet[0] ?? {})), "quiet carries whole rows");
  });

  await check("in flight means sent and open, the same as pipeline_stats", async () => {
    const diagnosis = await pipeline.diagnoseSearch(c.id);
    ok(diagnosis.inFlight === 1, `inFlight is ${diagnosis.inFlight}`);
    ok(diagnosis.bySource.every((row) => row.rate === null || row.sent >= 5), "a rate from fewer than five");
    ok(!("byResume" in diagnosis), "per-resume rates are back in the diagnosis");
  });

  await check("moving back to the wishlist clears the applied date", async () => {
    const moved = await pipeline.moveApplicationStage(c.id, quietApplied.application.id, "WISHLIST");
    ok(moved.appliedAt === null, "appliedAt survived");
    await pipeline.moveApplicationStage(c.id, quietApplied.application.id, "APPLIED");
  });

  await check("closing as ghosted is not an employer's rejection; closing as rejected is", async () => {
    const ghost = await pipeline.createApplicationIfNew(c.id, { company: "Ghostco", roleTitle: "PM", stage: "APPLIED" });
    await pipeline.moveApplicationStage(c.id, ghost.application.id, "LOST", undefined, { lossReasons: ["Ghosted"] });
    const no = await pipeline.createApplicationIfNew(c.id, { company: "Noco", roleTitle: "PM", stage: "APPLIED" });
    await pipeline.moveApplicationStage(c.id, no.application.id, "LOST", undefined, { lossReasons: ["Rejected"] });
    const last = async (id) =>
      (await db.activity.findFirst({ where: { applicationId: id, toStage: "LOST" }, orderBy: { occurredAt: "desc" } }))?.type;
    ok((await last(ghost.application.id)) === "STAGE_CHANGE", "ghosted logged as a rejection");
    ok((await last(no.application.id)) === "REJECTION", "rejected not logged as a rejection");
  });

  await check("being attached to an unsent application earns nobody a place on the warm list", async () => {
    await pipeline.createContact(c.id, { name: "Cold Target", applicationId: quietWish.application.id });
    const contacts = await db.contact.findMany({ where: { userId: c.id } });
    await db.contact.updateMany({ where: { userId: c.id }, data: { createdAt: old } });
    const rel = await pipeline.listRelationships(c.id);
    ok(!rel.worthKeepingWarm.some((row) => row.id === contacts[0].id), "a cold target is worth keeping warm");
  });

  await check("editing an interview's outcome rewrites its timeline line", async () => {
    const booked = await interviews.scheduleInterview(c.id, quietApplied.application.id, { format: "VIDEO" });
    const held = await interviews.recordInterviewOutcome(c.id, booked.interview.id, { outcome: "HELD", debrief: "Went fine" });
    await interviews.updateInterview(c.id, booked.interview.id, { outcome: "PASSED", debrief: "They moved me on" });
    const line = await db.activity.findUnique({ where: { id: held.activityId } });
    ok(line.body.includes("They moved me on"), `the timeline still says: ${line.body}`);
  });

  // --- Tools that absorbed others ------------------------------------------------
  await check("move_application_stage moves a list, with the note on every timeline", async () => {
    const one = await pipeline.createApplicationIfNew(c.id, { company: "Batchco", roleTitle: "PM", stage: "APPLIED" });
    const two = await pipeline.createApplicationIfNew(c.id, { company: "Batchco", roleTitle: "Lead", stage: "APPLIED" });
    const ids = [one.application.id, two.application.id];
    const result = await tool("move_application_stage")(c, { ids, stage: "LOST", note: "No reply since January" });
    ok(result.moved.length === 2, `moved ${result.moved.length}`);
    const lines = await db.activity.findMany({ where: { applicationId: { in: ids }, toStage: "LOST" } });
    ok(lines.length === 2 && lines.every((line) => line.body.includes("No reply since January")), "the note is not on both");
    const single = await tool("move_application_stage")(c, { id: one.application.id, stage: "APPLIED" });
    ok(single.stage === "APPLIED", "one id no longer moves");
  });

  await check("tag_records adds a label without taking the others off", async () => {
    const kept = await tagsData.createTag(c.id, { kind: "INDUSTRY", name: "Payments" });
    const added = await tagsData.createTag(c.id, { kind: "INDUSTRY", name: "Fintech" });
    const company = await pipeline.createCompany(c.id, { name: "Tagco" });
    await pipeline.tagCompanies(c.id, [company.id], { add: [kept.id] });
    await tool("tag_records")(c, { kind: "company", ids: [company.id], add: [added.id] });
    const links = await db.company.findUnique({ where: { id: company.id }, include: { tags: true } });
    ok(links.tags.length === 2, `the company carries ${links.tags.length} tags`);
    await refuses(tool("tag_records")(c, { kind: "application", ids: [company.id], add: [added.id] }), /kind/);
  });

  await check("restore_revision undoes one change by its change id", async () => {
    const held = await me.createRole(c.id, { company: "Undoco", title: "PM", background: "", summary: "before" });
    await me.updateRole(c.id, held.id, { summary: "after" }, MCP);
    await store.recordWrite({ userId: c.id, connectionId: "probe", connectionName: "Probe", tool: "update_role", summary: "x", recordId: held.id, versioned: true });
    const change = (await revisions.listChanges(c.id)).find((row) => row.recordId === held.id);
    await tool("restore_revision")(c, { change_id: change.id });
    const back = await db.role.findUnique({ where: { id: held.id } });
    ok(back.summary === "before", `summary is ${back.summary}`);
  });

  await check("filing something about a current job counts as a win", async () => {
    const current = await me.createRole(c.id, { company: "Nowco", title: "PM", background: "", isCurrent: true });
    await db.profile.upsert({ where: { userId: c.id }, update: { winsQuiet: 3 }, create: { userId: c.id, winsQuiet: 3 } });
    await me.appendToRoleBackground(c.id, current.id, "Shipped the billing rewrite");
    const profile = await db.profile.findUnique({ where: { userId: c.id } });
    ok(profile.winsQuiet === 0, `winsQuiet is ${profile.winsQuiet}`);
  });

  await check("whoami carries the setup status and the connection", async () => {
    const who = await tool("whoami")(c, {});
    ok(who.connection?.name === "Probe" && who.connection.scope === "FULL", "no connection in whoami");
    ok(who.setup && typeof who.setup === "object" && !("tourSeenAt" in who.setup), "setup is missing or carries the tour");
  });

  // --- Moving a workspace ------------------------------------------------------
  await check("an export carries interview rounds, questions, referrals and transfers, and restores once", async () => {
    const from = await person("from");
    const into = await person("into");
    const job = await pipeline.createApplicationIfNew(from.id, { company: "Roundco", roleTitle: "PM", stage: "INTERVIEWING" });
    const dana = await pipeline.createContact(from.id, { name: "Dana Round", email: "dana@roundco.invalid" });
    const booked = await interviews.scheduleInterview(from.id, job.application.id, {
      label: "Onsite",
      format: "ONSITE",
      interviewerIds: [dana.id],
    });
    await interviews.addQuestions(from.id, booked.interview.id, [{ question: "Tell me about a launch that slipped", answer: "The billing rewrite" }]);
    await interviews.recordInterviewOutcome(from.id, booked.interview.id, { outcome: "HELD", debrief: "Went well" });
    await referrals.createReferral(from.id, { contactId: dana.id, applicationId: job.application.id, status: "AGREED" });
    await transferables.createTransferable(from.id, { have: "Looker", covers: ["Tableau"] });

    const file = JSON.parse(JSON.stringify(await transfer.exportWorkspace(from.id)));
    for (const name of ["interviews", "interviewers", "interviewQuestions", "referrals", "transferableSkills"]) {
      ok(file.counts[name] === 1, `${name} exported ${file.counts[name]}`);
    }
    const first = await transfer.importWorkspace(into.id, file);
    ok(first.problems.length === 0, `problems: ${first.problems.join("; ")}`);
    const round = await db.interview.findFirst({ where: { userId: into.id }, include: { interviewers: true, questions: true } });
    ok(round?.label === "Onsite" && round.format === "ONSITE" && round.outcome === "HELD", "the round did not come back as it was");
    ok(round.interviewers.length === 1 && round.questions.length === 1, "the round lost its interviewer or its question");
    ok(round.activityId !== null, "the round lost its timeline line");
    ok((await db.referral.count({ where: { userId: into.id, status: "AGREED" } })) === 1, "the referral did not come back");
    ok((await db.transferableSkill.count({ where: { userId: into.id } })) === 1, "the transfer did not come back");
    const second = await transfer.importWorkspace(into.id, file);
    const again = Object.values(second.created).reduce((sum, n) => sum + n, 0);
    ok(again === 0, `a second import created ${JSON.stringify(second.created)}`);
  });

  // --- The answers bank and the extension key -------------------------------
  await check("an answer is refused without evidence, or with someone else's", async () => {
    const theirs = await me.createRole(b.id, { company: "Other Co", title: "Engineer" });
    await refuses(answers.createAnswer(a.id, { question: "Notice period?", answer: "Two weeks", evidence: [] }), /needs evidence/);
    await refuses(
      answers.createAnswer(a.id, { question: "Notice period?", answer: "Two weeks", evidence: [{ kind: "role", id: theirs.id, quote: "x" }] }),
      /No role with id/,
    );
    await refuses(
      tool("save_answer")(a, { question: "Notice period?", answer: "Two weeks" }),
      /needs evidence/,
    );
    ok((await db.answer.count({ where: { userId: a.id } })) === 0, "a refused answer was saved");
  });

  await check("one person's answer cannot be read, changed, matched or counted by another", async () => {
    const saved = await tool("save_answer")(a, {
      question: "Will you now or in the future require visa sponsorship?",
      answer: "No",
      evidence: [{ kind: "stated", quote: "I'm a citizen, no sponsorship needed" }],
    });
    await refuses(answers.updateAnswer(b.id, saved.id, { answer: "Yes" }), /No answer/);
    await refuses(answers.deleteAnswer(b.id, saved.id), /No answer/);
    ok((await answers.matchQuestions(b.id, ["Do you require sponsorship?"])).length === 0, "b matched a's answer");
    ok((await answers.recordAnswerUse(b.id, [saved.id])).recorded === 0, "b counted a use of a's answer");
    const matched = await answers.matchQuestions(a.id, ["Do you require visa sponsorship?", "First name"]);
    ok(matched.length === 1 && matched[0].answer === "No", `matched ${JSON.stringify(matched)}`);
    const listed = await tool("list_answers")(a, { query: "Will you require sponsorship?" });
    ok(listed.match === saved.id, "list_answers did not name the match");
  });

  await check("the extension key resolves to its owner, dies on rotation and revocation", async () => {
    const first = await extension.mintExtensionKey(a.id, "http://probe.invalid");
    const token = first.url.split("/").pop();
    ok((await extension.userByExtensionToken(token))?.user.id === a.id, "the key did not resolve");
    ok((await extension.userByExtensionToken(token.replace("ext_", "cap_"))) === null, "a capture-shaped token resolved");
    const second = await extension.mintExtensionKey(a.id, "http://probe.invalid");
    ok((await extension.userByExtensionToken(token)) === null, "the rotated key still resolves");
    await extension.revokeExtensionKey(a.id);
    ok((await extension.userByExtensionToken(second.url.split("/").pop())) === null, "the revoked key still resolves");
  });

  await check("the extension's badges leave archived jobs, companies and people out", async () => {
    const job = await pipeline.createApplicationIfNew(a.id, {
      company: "Badge Co, Inc.",
      roleTitle: "Designer",
      jobUrl: "https://job-boards.greenhouse.io/badgeco/jobs/42?utm_source=x",
    });
    const friend = await pipeline.createContact(a.id, { name: "Pat Friend", companies: ["Badge Co, Inc."] });
    let status = await extension.postingStatus(a.id, { url: "https://job-boards.greenhouse.io/badgeco/jobs/42", company: "Badge Co" });
    ok(status.posting.length === 1 && status.people.length === 1, `before: ${JSON.stringify(status)}`);
    ok((await extension.postingStatus(b.id, { url: "https://job-boards.greenhouse.io/badgeco/jobs/42", company: "Badge Co" })).posting.length === 0, "b saw a's job");
    await archive.archiveRecords(a.id, "contact", [friend.id]);
    await archive.archiveRecords(a.id, "application", [job.application.id]);
    status = await extension.postingStatus(a.id, { url: "https://job-boards.greenhouse.io/badgeco/jobs/42", company: "Badge Co" });
    ok(status.posting.length === 0 && status.people.length === 0, `after archiving: ${JSON.stringify(status)}`);
  });

  await check("answers travel in the export and do not duplicate on a second import", async () => {
    const from = await person("answers-from");
    const into = await person("answers-into");
    const role = await me.createRole(from.id, { company: "Acme", title: "PM" });
    await answers.createAnswer(from.id, {
      question: "Why are you leaving?",
      answer: "Looking for a larger scope",
      evidence: [{ kind: "role", id: role.id, quote: "Owned the roadmap" }],
    });
    const file = JSON.parse(JSON.stringify(await transfer.exportWorkspace(from.id)));
    ok(file.counts.answers === 1, `answers exported ${file.counts.answers}`);
    await transfer.importWorkspace(into.id, file);
    const landed = await db.answer.findFirst({ where: { userId: into.id } });
    const newRole = await db.role.findFirst({ where: { userId: into.id } });
    ok(landed?.evidence?.[0]?.id === newRole.id, "the evidence did not follow its role");
    const again = await transfer.importWorkspace(into.id, file);
    ok(!again.created.answers, "a second import duplicated the answer");
  });

  // --- Instance surface -------------------------------------------------------
  await check("a scheduled job is only called running once something has called it, and its clock is not a variable", async () => {
    const keys = ["digest_token", "digest_ran_at", "background_jobs"];
    const before = await db.setting.findMany({ where: { key: { in: keys } } });
    try {
      await db.setting.deleteMany({ where: { key: { in: keys } } });
      // In-app jobs are on by default, and count as a scheduler with no token.
      let state = await scheduled.scheduleState("digest");
      ok(state.enabled && !state.running, `in-app jobs on by default: ${JSON.stringify(state)}`);
      await settingsLib.setSetting("background_jobs", "0");
      state = await scheduled.scheduleState("digest");
      ok(!state.enabled && !state.running && state.note.includes("off"), `with no token: ${JSON.stringify(state)}`);
      await settingsLib.setSetting("digest_token", "probe-token-not-a-secret");
      state = await scheduled.scheduleState("digest");
      ok(state.enabled && !state.running && state.note.includes("yet"), `never called: ${JSON.stringify(state)}`);
      await scheduled.recordJobRun("digest");
      state = await scheduled.scheduleState("digest");
      ok(state.running && state.note === "", `just ran: ${JSON.stringify(state)}`);
      await scheduled.recordJobRun("digest", new Date(Date.now() - 3 * 86_400_000));
      state = await scheduled.scheduleState("digest");
      ok(!state.running && state.note.includes("stopped"), `stale: ${JSON.stringify(state)}`);
      const variables = await settingsLib.listVariables();
      ok(!variables.some((row) => row.key === "digest_ran_at"), "the clock is listed as a variable");
    } finally {
      await db.setting.deleteMany({ where: { key: { in: keys } } });
      for (const row of before) await db.setting.create({ data: { key: row.key, value: row.value } });
    }
  });

  await check("beginner mode reaches one person's briefing and nobody else's", async () => {
    const { instructionsFor } = await load("mcp/handler.ts");
    await tool("update_profile")(a, { beginnerMode: true });
    ok((await me.beginnerModeOf(a.id)) === true, "the switch did not save");
    ok((await instructionsFor(a)).includes("BEGINNER MODE"), "a's briefing lacks the paragraph");
    ok(!(await instructionsFor(b)).includes("BEGINNER MODE"), "b's briefing carries a's switch");
    await tool("update_profile")(a, { beginnerMode: false });
    ok(!(await instructionsFor(a)).includes("BEGINNER MODE"), "turning it off did not take it out");
  });

  await check("a retried create returns the first row instead of making a second", async () => {
    const first = await tool("create_application")(a, { company: "Retry Probe Co", roleTitle: "Retry Engineer" });
    const again = await tool("create_application")(a, { company: "retry probe co ", roleTitle: "Retry Engineer" });
    ok(again.alreadyCreated === true && again.id === first.id, `second create made ${again.id}`);
    const count = await db.application.count({ where: { userId: a.id, roleTitle: "Retry Engineer" } });
    ok(count === 1, `${count} rows`);
    const otherPerson = await tool("create_application")(b, { company: "Retry Probe Co", roleTitle: "Retry Engineer" });
    ok(!otherPerson.alreadyCreated && otherPerson.id !== first.id, "b's create returned a's row");
    const person = await tool("create_contact")(a, { name: "Retry Person", email: "r@probe.invalid" });
    const twice = await tool("create_contact")(a, { name: "Retry Person", email: "r@probe.invalid" });
    ok(twice.alreadyCreated === true && twice.id === person.id, "contact retry made a second");
  });

  await check("dry runs change nothing, and never see another person's rows", async () => {
    const app = await tool("create_application")(a, { company: "Dry Run Co", roleTitle: "Dry Runner" });
    const theirs = await tool("create_application")(b, { company: "Dry Run Co", roleTitle: "Theirs" });
    const move = await tool("move_application_stage")(a, { ids: [app.id, theirs.id], stage: "APPLIED", dry_run: true });
    ok(move.dryRun && move.wouldMove.length === 1 && move.wouldSkip[0] === theirs.id, JSON.stringify(move));
    ok((await db.application.findUnique({ where: { id: app.id } })).stage === "WISHLIST", "the dry run moved it");
    const arch = await tool("archive_records")(a, { kind: "company", ids: [app.companyId], dry_run: true });
    ok(arch.dryRun && arch.wouldArchive[0]?.withIt.includes("1 application"), JSON.stringify(arch));
    ok((await db.company.findUnique({ where: { id: app.companyId } })).archivedAt === null, "the dry run archived it");
  });

  await check("lean lists carry no owner ids and keep what a person asks about", async () => {
    const rows = await tool("list_contacts")(a, {});
    const text = JSON.stringify(rows);
    ok(!text.includes('"userId"'), "a userId leaked into a lean list");
    ok(rows.some((row) => row.name === "Retry Person"), "the row itself went missing");
    const full = await tool("list_contacts")(a, { detail: true });
    ok(JSON.stringify(full).includes('"userId"'), "detail did not return the full row");
  });

  await check("a list read without the posting leaves it out, and the same rows come back", async () => {
    const made = await pipeline.createApplication(b.id, {
      company: "Probe Posting Co",
      roleTitle: "Reader",
      jobDescription: "Needs Rust and a long posting",
    });
    const full = await pipeline.listApplications(b.id, { includeClosed: true });
    const lean = await pipeline.listApplications(b.id, { includeClosed: true, posting: false });
    ok(full.find((row) => row.id === made.id)?.jobDescription.includes("Rust"), "the default read lost the posting");
    ok(lean.length === full.length && lean.every((row) => !("jobDescription" in row)), "posting: false still read it");
    const { matchesFilters, EMPTY_FILTERS } = await load("pipeline-filters.ts");
    const search = { ...EMPTY_FILTERS, search: "rust" };
    ok(full.some((row) => matchesFilters(row, search)), "the board's search no longer matches the posting");
    ok(lean.every((row) => matchesFilters(row, EMPTY_FILTERS)), "a lean row fails a filter that asks nothing");
  });

  await check("a spreadsheet import dry-runs clean, writes once, and never matches another person's board", async () => {
    await tool("create_application")(b, { company: "Sheet Probe Co", roleTitle: "Sheet Analyst" });
    const text = "Company,Title,Status,Date Applied,Recruiter,Recruiter Email\nSheet Probe Co,Sheet Analyst,Phone screen,2026-11-02,Sheet Person,sheet@probe.invalid\nOther Sheet Co,Sheet Lead,Maybe later,,,\n";
    const dry = await tool("import_everything")(a, { text, dry_run: true });
    ok(dry.dryRun && dry.created.applications === 2 && dry.duplicates.length === 0, JSON.stringify(dry));
    ok(dry.mapping.contactEmail === "Recruiter Email", `mapping ${JSON.stringify(dry.mapping)}`);
    ok((await db.application.count({ where: { userId: a.id, roleTitle: "Sheet Analyst" } })) === 0, "the dry run wrote");
    const real = await tool("import_everything")(a, { text });
    ok(real.created.applications === 2 && real.created.contacts === 1, JSON.stringify(real.created));
    const row = await db.application.findFirst({ where: { userId: a.id, roleTitle: "Sheet Analyst" } });
    ok(row?.stage === "INTERVIEWING", `stage ${row?.stage}`);
    const parked = await db.application.findFirst({ where: { userId: a.id, roleTitle: "Sheet Lead" } });
    ok(parked?.notes.includes("Maybe later"), "an unplaceable status was lost");
    const again = await tool("import_everything")(a, { text });
    ok(again.created.applications === 0 && again.duplicates.length === 2, "a second import added rows");
  });

  await check("a calendar feed serves its owner's dates and nobody's once revoked", async () => {
    const feeds = await load("data/calendar-feed.ts");
    const app = await tool("create_application")(a, { company: "Feed Probe Co", roleTitle: "Feed Engineer" });
    await tool("create_task")(a, { title: "Feed probe task", dueAt: new Date(Date.now() + 86_400_000).toISOString(), applicationId: app.id });
    await tool("create_task")(b, { title: "Not yours task", dueAt: new Date(Date.now() + 86_400_000).toISOString() });
    const minted = await tool("set_capture_link")(a, { calendar: true });
    ok(minted.exists, JSON.stringify(minted));
    const token = (await db.calendarFeed.findUnique({ where: { userId: a.id } }))?.token;
    ok(token?.startsWith("cal_"), `token ${token}`);
    const owner = await feeds.userByCalendarToken(token);
    ok(owner?.id === a.id, "the token did not resolve to its owner");
    const ics = await feeds.calendarFeedIcs(owner.id);
    ok(ics.includes("Feed probe task") && !ics.includes("Not yours task"), "the feed has the wrong person's dates");
    await tool("set_capture_link")(a, { calendar: true, off: true });
    ok((await feeds.userByCalendarToken(token)) === null, "a revoked token still resolves");
  });

  await check("a new connection starts on the starter set, and widening it serves everything", async () => {
    const { toolsFor } = await load("mcp/tools.ts");
    const { instructionsFor } = await load("mcp/handler.ts");
    const made = await tool("create_connection")(a, { client: "cursor", name: "Starter probe" });
    ok(made.scope === "STARTER", `created as ${made.scope}`);
    const starter = toolsFor(a, "STARTER").map((t) => t.name);
    ok(starter.length < toolsFor(a, "FULL").length / 2, `starter serves ${starter.length}`);
    for (const name of ["search_me", "capture_job_posting", "tailor_resume_for_application", "update_connection", "apply_to_this"]) {
      ok(starter.includes(name), `starter lacks ${name}`);
    }
    ok(!starter.some((name) => name.startsWith("admin_")), "an admin tool in starter");
    ok((await instructionsFor(a, "STARTER")).includes("update_connection scope FULL"), "the briefing does not say how to widen");
    await tool("update_connection")(a, { id: made.id, scope: "FULL" });
    ok((await db.mcpConnection.findUnique({ where: { id: made.id } })).scope === "FULL", "widening did not save");
    let refused = false;
    try {
      await tool("create_connection")(a, { client: "cursor", scope: "EVERYTHING" });
    } catch {
      refused = true;
    }
    ok(refused, "an unknown scope was accepted");
  });

  await check("resources list and read only the reader's own documents, inside its scope", async () => {
    const { listResources, readResource } = await load("mcp/resources.ts");
    const ctxFor = (user, scope = "FULL") => ({ userId: user.id, user, connectionId: "probe", connectionName: "Probe", scope, baseUrl: "http://probe.invalid" });
    const mine = await resumes.createResume(a.id, { name: "Resource probe resume" });
    const theirs = await resumes.createResume(b.id, { name: "Not yours resume" });
    const listed = (await listResources(ctxFor(a))).map((r) => r.uri);
    ok(listed.includes("hired://me") && listed.includes(`hired://resumes/${mine.id}`), JSON.stringify(listed));
    ok(!listed.includes(`hired://resumes/${theirs.id}`), "another person's resume is listed");
    const read = await readResource(`hired://resumes/${mine.id}`, ctxFor(a));
    ok(read.ok && JSON.stringify(read.data).includes("Resource probe resume"), "own resume did not read");
    const stolen = await readResource(`hired://resumes/${theirs.id}`, ctxFor(a));
    ok(!stolen.ok && !JSON.stringify(stolen).includes("Not yours resume"), "read another person's resume");
    const pipelineOnly = (await listResources(ctxFor(a, "PIPELINE"))).map((r) => r.uri);
    ok(!pipelineOnly.includes("hired://me"), "a PIPELINE connection is offered Me");
    ok(!(await readResource("hired://me", ctxFor(a, "PIPELINE"))).ok, "a PIPELINE connection read Me");
  });

  // --- Plans, the badge, friend invitations, the wrapped card -------------
  {
    const keys = ["plan_limits", "plan_free_applications", "plan_free_resumes", "friend_invites"];
    const saved = await db.setting.findMany({ where: { key: { in: keys } } });
    const plan = await load("data/plan.ts");
    const friends = await load("data/friends.ts");
    const wrapped = await load("data/wrapped.ts");
    try {
      await check("plan caps stop a new application on the free plan, never with limits off or for a payer", async () => {
        const c = await person("plan");
        await pipeline.createApplication(c.id, { company: "Cap Co", roleTitle: "One" });
        await settingsLib.setSetting("plan_free_applications", "1");
        await settingsLib.setSetting("plan_limits", "0");
        await pipeline.createApplication(c.id, { company: "Cap Co", roleTitle: "Two, limits off" });
        await settingsLib.setSetting("plan_limits", "1");
        await refuses(pipeline.createApplication(c.id, { company: "Cap Co", roleTitle: "Three" }), /free plan/);
        await refuses(tool("create_application")(c, { company: "Cap Co", roleTitle: "Three" }), /free plan/);
        // Archived applications do not count against the cap.
        const rows = await db.application.findMany({ where: { userId: c.id }, select: { id: true } });
        await db.application.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { archivedAt: new Date() } });
        await pipeline.createApplication(c.id, { company: "Cap Co", roleTitle: "After archiving" });
        await db.user.update({ where: { id: c.id }, data: { paidPlan: true } });
        await pipeline.createApplication(c.id, { company: "Cap Co", roleTitle: "Paying" });
        const summary = await plan.getPlan(c.id);
        ok(summary.tier === "paid" && summary.usage.applications.cap === null, JSON.stringify(summary.usage));
      });

      await check("a hidden badge comes back when the plan that hid it lapses", async () => {
        const d = await person("badge");
        const doc = await resumes.createResume(d.id, { name: "Badge", data: { header: { name: "B" }, sections: [] } });
        const { slug } = await resumes.publishResume(d.id, doc.id);
        await settingsLib.setSetting("plan_limits", "1");
        await refuses(resumes.setResumeBadge(d.id, doc.id, false), /paid plan/);
        await db.user.update({ where: { id: d.id }, data: { paidPlan: true } });
        await resumes.setResumeBadge(d.id, doc.id, false);
        ok((await resumes.getResumeBySlug(slug)).badge === false, "badge shown for a payer who hid it");
        await db.user.update({ where: { id: d.id }, data: { paidPlan: false } });
        ok((await resumes.getResumeBySlug(slug)).badge === true, "badge stayed hidden after a lapse");
        ok(!("userId" in (await resumes.getResumeBySlug(slug))), "the public read carries the owner id");
      });

      await check("server PDF and the mail sweep are refused on the free plan", async () => {
        const e = await person("pdf");
        await settingsLib.setSetting("plan_limits", "1");
        ok((await plan.planAllows(e.id, "serverPdf")) === false, "free plan allowed server PDF");
        const mailSweep = await load("data/mail-sweep.ts");
        await refuses(mailSweep.setMailSweep(e.id, true), /paid plan/);
        await mailSweep.setMailSweep(e.id, false);
        await settingsLib.setSetting("plan_limits", "0");
        ok((await plan.planAllows(e.id, "serverPdf")) === true, "limits off still refused");
      });

      await check("friend invitations: off by default, counted, and never replace a waiting invite", async () => {
        const f = await person("friend");
        await settingsLib.setSetting("friend_invites", "0");
        await refuses(friends.inviteFriend(f.id, { email: `x-${stamp}@probe.invalid`, baseUrl: "http://probe.invalid" }), /isn't turned on/);
        await settingsLib.setSetting("friend_invites", "1");
        // An invitation somebody else already sent for this address stays as it was.
        await db.invite.create({
          data: { email: `held-${stamp}@probe.invalid`, token: `probe-held-${stamp}`, invitedById: a.id, expiresAt: new Date(Date.now() + 86400_000), passwordHash: "kept" },
        });
        await refuses(friends.inviteFriend(f.id, { email: `held-${stamp}@probe.invalid`, baseUrl: "http://probe.invalid" }), /already has an invitation/);
        ok((await db.invite.findUnique({ where: { token: `probe-held-${stamp}` } }))?.passwordHash === "kept", "the waiting invite was replaced");
        const sent = await tool("invite_friend")(f, { email: `new-${stamp}@probe.invalid` });
        ok(sent.left === 0 && sent.acceptUrl.includes("/invite/"), JSON.stringify(sent));
        const invite = await db.invite.findFirst({ where: { email: `new-${stamp}@probe.invalid` } });
        ok(invite.role === "MEMBER" && invite.invitedById === f.id, "wrong role or inviter");
        await refuses(friends.inviteFriend(f.id, { email: `more-${stamp}@probe.invalid`, baseUrl: "http://probe.invalid" }), /used all 1/);
        // B sees none of F's invitations.
        ok((await friends.friendInviteStatus(b.id)).sent.every((row) => !row.email.includes(`new-${stamp}`)), "another person's invite is listed");
        await db.invite.deleteMany({ where: { email: { in: [`held-${stamp}@probe.invalid`, `new-${stamp}@probe.invalid`] } } });
      });

      await check("a sealed checkout reference links only its own account, and never moves a customer", async () => {
        const billing = await load("billing.ts");
        const { checkoutReference } = await load("plan.ts");
        const h = await person("checkout");
        const settings = { stripeWebhookSecret: "whsec_probe" };
        const ref = checkoutReference(h.id, "whsec_probe");
        ok(!(await billing.linkCheckoutReference({ reference: ref, customerId: "cus_x", settings: { stripeWebhookSecret: "other" } })), "linked under the wrong secret");
        ok(await billing.linkCheckoutReference({ reference: ref, customerId: `cus_${stamp}`, settings }), "did not link");
        ok((await db.user.findUnique({ where: { id: h.id } })).stripeCustomerId === `cus_${stamp}`, "customer not stored");
        ok(!(await billing.linkCheckoutReference({ reference: ref, customerId: `cus_other_${stamp}`, settings })), "replaced an existing customer");
        const forged = checkoutReference(b.id, "whsec_probe").replace(/_[0-9a-f]+$/, ref.slice(ref.lastIndexOf("_")));
        ok(!(await billing.linkCheckoutReference({ reference: forged, customerId: `cus_f_${stamp}`, settings })), "a forged reference linked");
      });

      await check("the wrapped card counts one year, leaves archived rows out, and names no company unasked", async () => {
        const g = await person("wrapped");
        await settingsLib.setSetting("plan_limits", "0");
        const year = new Date().getUTCFullYear();
        const mid = new Date(Date.UTC(year, 5, 15));
        const kept = await pipeline.createApplication(g.id, { company: "Wrap Co", roleTitle: "Kept", stage: "APPLIED" });
        const gone = await pipeline.createApplication(g.id, { company: "Gone Co", roleTitle: "Archived", stage: "APPLIED" });
        await pipeline.createApplication(g.id, { company: "Old Co", roleTitle: "Last year", stage: "APPLIED" });
        const rows = await db.application.findMany({ where: { userId: g.id }, select: { id: true, roleTitle: true } });
        for (const row of rows) {
          await db.application.update({
            where: { id: row.id },
            data: { appliedAt: row.roleTitle === "Last year" ? new Date(Date.UTC(year - 1, 5, 15)) : mid },
          });
        }
        await db.application.update({ where: { id: gone.id }, data: { archivedAt: new Date() } });
        await db.application.update({ where: { id: kept.id }, data: { stage: "ACCEPTED" } });
        await db.activity.create({ data: { userId: g.id, applicationId: kept.id, type: "STAGE_CHANGE", toStage: "ACCEPTED", body: "Accepted" } });
        const stats = await wrapped.searchWrapped(g.id, { year });
        ok(stats.applied === 1 && stats.offers === 1 && stats.accepted, JSON.stringify(stats));
        ok(stats.acceptedAt === "", "named the company unasked");
        ok((await wrapped.searchWrapped(g.id, { year, nameCompany: true })).acceptedAt === "Wrap Co", "did not name it when asked");
      });
    } finally {
      await db.setting.deleteMany({ where: { key: { in: keys } } });
      for (const row of saved) await settingsLib.setSetting(row.key, row.value);
    }
  }

  await check("the action inbox holds only the reader's own live items", async () => {
    const soon = new Date(Date.now() - 3600_000);
    const live = await pipeline.createApplication(a.id, { company: "Inboxco", roleTitle: "PM", stage: "APPLIED" });
    const gone = await pipeline.createApplication(a.id, { company: "Inboxco", roleTitle: "Gone PM", stage: "APPLIED" });
    const theirs = await pipeline.createApplication(b.id, { company: "Inboxco", roleTitle: "Their PM", stage: "APPLIED" });
    await db.application.updateMany({ where: { id: { in: [live.id, gone.id, theirs.id] } }, data: { nextFollowUpAt: soon } });
    await archive.archiveRecords(a.id, "application", [gone.id]);
    const { items } = await inbox.actionInbox(a.id, { withinDays: 1 });
    const ids = items.map((item) => item.id);
    ok(ids.includes(live.id), "a due follow-up is missing");
    ok(!ids.includes(gone.id), "an archived application is in the inbox");
    ok(!ids.includes(theirs.id), "another person's follow-up is in the inbox");
    ok(items.find((item) => item.id === live.id)?.overdue === true, "an overdue follow-up is not marked overdue");
    const viaTool = await tool("list_follow_ups")(a, { inbox: true, withinDays: 1 });
    ok(viaTool.items.some((item) => item.id === live.id), "list_follow_ups inbox:true does not match the screen");

    // The jobs feed's strongest new matches queue last; weak ones, other
    // people's and ones at an archived company never do.
    const row = (userId, companyId, externalId, score) => ({
      userId, companyId, provider: "GREENHOUSE", externalId, title: `Role ${externalId}`, url: `https://example.invalid/${externalId}`, score,
    });
    const liveCompany = (await db.application.findUnique({ where: { id: live.id }, select: { companyId: true } })).companyId;
    const binned = await pipeline.createApplication(a.id, { company: "Inbox Binned Co", roleTitle: "PM" });
    const binnedCompany = (await db.application.findUnique({ where: { id: binned.id }, select: { companyId: true } })).companyId;
    await archive.archiveRecords(a.id, "company", [binnedCompany]);
    const theirCompany = (await db.application.findUnique({ where: { id: theirs.id }, select: { companyId: true } })).companyId;
    await db.feedItem.createMany({
      data: [
        row(a.id, liveCompany, "inbox-strong", 90),
        row(a.id, liveCompany, "inbox-weak", 30),
        row(a.id, binnedCompany, "inbox-binned", 95),
        row(b.id, theirCompany, "inbox-theirs", 99),
      ],
    });
    const withFeed = (await inbox.actionInbox(a.id, { withinDays: 1 })).items;
    const titles = withFeed.filter((item) => item.kind === "feed").map((item) => item.title);
    ok(titles.some((title) => title.startsWith("Role inbox-strong")), `a strong match is missing: ${JSON.stringify(titles)}`);
    ok(!titles.some((title) => /inbox-(weak|binned|theirs)/.test(title)), `a weak, archived or foreign match is queued: ${JSON.stringify(titles)}`);
    ok(withFeed[withFeed.length - 1].kind === "feed", "a match sorts ahead of something somebody is waiting on");
    const strong = withFeed.find((item) => item.kind === "feed");
    ok(strong.primary.tool === "triage_job_feed" && strong.dismiss?.tool === "triage_job_feed", "a match's verbs do not name triage_job_feed");
    await feedData.triage(a.id, [strong.id], "dismiss");
    ok(!(await inbox.actionInbox(a.id, { withinDays: 1 })).items.some((item) => item.id === strong.id), "a dismissed match stays in the inbox");
    // The feed's own checks further down count rows; leave them none of these.
    await db.feedItem.deleteMany({ where: { externalId: { startsWith: "inbox-" } } });
  });

  await check("the apply checklist reads only the reader's own live application", async () => {
    const job = await pipeline.createApplication(a.id, { company: "Applyco", roleTitle: "PM" });
    const sheet = await apply.applyChecklist(a.id, job.id);
    ok(sheet.ready === false && sheet.items.find((item) => item.key === "resume")?.done === false, "an empty job reads as ready");
    const mine = await resumes.createResume(a.id, { name: "Applyco resume" });
    await pipeline.updateApplication(a.id, job.id, { resumeId: mine.id, jobDescription: "x".repeat(200) });
    ok((await apply.applyChecklist(a.id, job.id)).ready === true, "posting and resume on file did not make it ready");
    await refuses(apply.applyChecklist(b.id, job.id), /No application/);
    await archive.archiveRecords(a.id, "application", [job.id]);
    await refuses(apply.applyChecklist(a.id, job.id), /No application/);
  });

  // --- Career mode, network paths, the mail reading queue, the assistant key ---
  await check("who_do_i_know finds only the asker's contacts and connections, and never archived ones", async () => {
    const network = await load("data/network.ts");
    const app = await pipeline.createApplication(a.id, { company: "Netpath Probe, Inc.", roleTitle: "Engineer", stage: "APPLIED" });
    const companyId = app.companyId;
    const friend = await pipeline.createContact(a.id, { name: "Friendly Probe", companyIds: [companyId], tags: ["ex-colleague"] });
    const gone = await pipeline.createContact(a.id, { name: "Archived Probe", companyIds: [companyId] });
    await archive.archiveRecords(a.id, "contact", [gone.id]);
    await network.replaceConnections(a.id, [
      { name: "Linked Stranger", title: "PM", company: "NETPATH PROBE", email: "", linkedin: "", connectedAt: "01 Jan 2024" },
      { name: "Friendly Probe", title: "", company: "Netpath Probe", email: "", linkedin: "", connectedAt: "" },
      { name: "Elsewhere", title: "", company: "Netpath Probe Health", email: "", linkedin: "", connectedAt: "" },
    ]);
    await network.replaceConnections(b.id, [
      { name: "B Only", title: "", company: "Netpath Probe", email: "", linkedin: "", connectedAt: "" },
    ]);
    const result = await tool("who_do_i_know")(a, { application_id: app.id });
    const names = result.paths.map((p) => p.name);
    ok(names[0] === "Friendly Probe" && result.paths[0].warmth === "warm", JSON.stringify(result.paths));
    ok(names.includes("Linked Stranger"), "the LinkedIn connection was not matched across case and suffix");
    ok(!names.includes("Archived Probe"), "an archived contact was offered as a way in");
    ok(!names.includes("B Only"), "another person's connection leaked");
    ok(!names.includes("Elsewhere"), "a different employer was matched");
    ok(names.filter((n) => n === "Friendly Probe").length === 1, "one person listed twice");
    const across = await tool("who_do_i_know")(a, {});
    ok(across.companies.some((row) => row.companyId === companyId), "the sweep across targets missed it");
    await refuses(tool("who_do_i_know")(b, { application_id: app.id }), /No application/);
  });

  await check("career mode reads the current role, and the 90-day plan is idempotent", async () => {
    const career = await load("data/career.ts");
    const before = await tool("career_mode")(b, {});
    ok(before.on === false, "career mode on with no role and no accepted job");
    const role = await me.createRole(b.id, { company: "Careerco", title: "Lead", startDate: "2026-12", isCurrent: true });
    const first = await tool("career_mode")(b, { start_plan: true });
    ok(first.plan.created.length === 9 && first.mode.plan.started, JSON.stringify(first.plan));
    const again = await career.startNinetyDayPlan(b.id);
    ok(again.created.length === 0 && again.skipped === 9, "the plan was added twice");
    await me.createNote(b.id, { title: "1:1 with Sam", tags: ["1:1"], roleId: role.id });
    const mode = await career.careerMode(b.id);
    ok(mode.role?.id === role.id && mode.oneOnOnes.count === 1, JSON.stringify(mode.oneOnOnes));
    await refuses(career.startNinetyDayPlan(a.id, role.id), /No role/);
  });

  await check("mail waiting to be read is per person, and archived jobs drop out of the hint", async () => {
    const mail = await load("data/mail-sweep.ts");
    const app = await pipeline.createApplication(a.id, { company: "Mailread Probe", roleTitle: "Analyst", stage: "APPLIED" });
    await db.mailToRead.create({ data: { userId: a.id, threadId: "acct:t1", subject: "Next steps", from: "r@mailread.invalid", at: new Date(), applicationId: app.id } });
    await db.mailToRead.create({ data: { userId: a.id, threadId: "acct:t2", subject: "Old", from: "r@mailread.invalid", at: new Date(Date.now() - 86_400_000) } });
    const listed = await mail.listMailToRead(a.id);
    ok(listed.total === 2 && listed.rows[0].applicationId === app.id, JSON.stringify(listed));
    ok((await mail.listMailToRead(b.id)).total === 0, "another person's queue leaked");
    await db.application.update({ where: { id: app.id }, data: { archivedAt: new Date() } });
    ok((await mail.listMailToRead(a.id)).rows[0].applicationId === null, "an archived application was still offered");
    ok((await mail.markMailRead(b.id, ["acct:t1"])).marked === 0, "one person marked another's mail read");
    ok((await mail.markMailRead(a.id, ["acct:t1"])).marked === 1, "marking read did nothing");
    ok((await tool("get_mail_sweep")(a, {})).toReadTotal === 1, "get_mail_sweep did not carry the queue");
  });

  await check("a personal assistant key is the asker's alone, and the page names only their own records", async () => {
    const assistant = await load("data/assistant.ts");
    const instance = { apiKey: "", model: "m-instance" };
    ok((await assistant.keyForTurn(a.id, instance)) === null, "a turn ran with no key anywhere");
    await refuses(assistant.setAssistantKey(a.id, { apiKey: "not-a-key" }), /does not look like/);
    const view = await assistant.setAssistantKey(a.id, { apiKey: "sk-ant-probe-0123456789abcdefghijWXYZ" });
    ok(view.set && view.hint === "WXYZ" && !JSON.stringify(view).includes("sk-ant"), "the view shows the key");
    const turn = await assistant.keyForTurn(a.id, instance);
    ok(turn.own && turn.model === "m-instance", JSON.stringify({ own: turn.own, model: turn.model }));
    ok((await assistant.keyForTurn(b.id, instance)) === null, "another person's key was used");
    ok((await assistant.keyForTurn(b.id, { apiKey: "inst", model: "m" })).own === false, "instance key not used as fallback");
    const app = await pipeline.createApplication(a.id, { company: "Pagectx Probe", roleTitle: "Designer", stage: "APPLIED" });
    ok((await assistant.describePage(a.id, `/applications/${app.id}`))?.includes("Designer at Pagectx Probe"), "own page not named");
    ok((await assistant.describePage(b.id, `/applications/${app.id}`)) === null, "named another person's application");
    await assistant.clearAssistantKey(a.id);
    ok(!(await assistant.getAssistantKey(a.id)).set, "the key survived removal");
  });

  await check("a webhook belongs to one person: nobody else can list, change, test or delete it", async () => {
    const hooks = await load("data/webhooks.ts");
    const made = await hooks.createWebhook(a.id, { url: "https://example.com/hook", events: ["application.created"] });
    ok(made.secret.startsWith("whsec_"), "no secret on create");
    ok(!(await hooks.listWebhooks(b.id)).some((hook) => hook.id === made.id), "listed for another person");
    ok(!JSON.stringify(await hooks.listWebhooks(a.id)).includes(made.secret), "the list leaks the secret");
    await refuses(hooks.updateWebhook(b.id, made.id, { active: false }), /No webhook/);
    await refuses(hooks.testWebhook(b.id, made.id), /No webhook/);
    await refuses(hooks.deleteWebhook(b.id, made.id), /No webhook/);
    await refuses(hooks.createWebhook(a.id, { url: "http://example.com/plain" }), /https/);
    await refuses(hooks.createWebhook(a.id, { url: "https://127.0.0.1/hook" }), /network|address/i);
    await refuses(hooks.createWebhook(a.id, { url: "https://example.com/x", events: ["application.exploded"] }), /Unknown event/);
    const sig = hooks.signPayload("whsec_test", "1700000000", '{"a":1}');
    ok(/^sha256=[0-9a-f]{64}$/.test(sig), sig);
    await tool("set_webhook")(a, { id: made.id, delete: true });
    ok((await hooks.listWebhooks(a.id)).length === 0, "set_webhook delete left it");
  });

  await check("a push device moves to whoever subscribes it, and preferences are one person's", async () => {
    const push = await load("data/push.ts");
    const subscription = { endpoint: `https://push.example.com/${stamp}`, keys: { p256dh: "k", auth: "a" } };
    await push.subscribePush(a.id, subscription, "Mozilla/5.0 (iPhone) Safari/604.1");
    await push.subscribePush(b.id, subscription, "");
    ok((await push.listPushDevices(a.id)).length === 0, "the device is listed for both people");
    ok((await push.listPushDevices(b.id)).length === 1, "the device did not move");
    ok((await push.unsubscribePush(a.id, subscription.endpoint)).removed === 0, "one person removed another's device");
    await push.setPushPreferences(a.id, { summaryHour: 6, dailySummary: false });
    ok((await push.getPushPreferences(b.id)).summaryHour === 8, "a preference reached another person");
    await refuses(push.setPushPreferences(a.id, { summaryHour: 25 }), /0 to 23/);
    ok(push.deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Version/17.0 Safari/604.1") === "Safari on iOS", "label");
  });

  await check("backups: nothing connected says how to connect, and a destination is one person's", async () => {
    const backups = await load("data/backups.ts");
    const listed = await backups.listBackups(a.id);
    ok(listed.length === 2 && listed.every((row) => !row.connected), JSON.stringify(listed));
    await refuses(backups.setBackupSchedule(a.id, "DROPBOX", { cadence: "DAILY" }), /not connected/);
    await refuses(backups.runBackup(a.id), /No backup destination/);
    await backups.connectBackupDestination(a.id, { provider: "DROPBOX", accountEmail: "a@probe.invalid", refreshToken: "r", accessToken: "t", expiresAt: null });
    ok((await backups.listBackups(b.id)).every((row) => !row.connected), "another person sees a's Dropbox");
    await refuses(backups.setBackupSchedule(b.id, "DROPBOX", { cadence: "DAILY" }), /not connected/);
    const set = await backups.setBackupSchedule(a.id, "DROPBOX", { cadence: "DAILY", keep: 3 });
    ok(set.cadence === "DAILY" && set.keep === 3, JSON.stringify(set));
    ok(!JSON.stringify(await tool("set_backup")(a, {})).includes('"refreshToken"'), "set_backup leaks a token");
    await db.backupDestination.deleteMany({ where: { userId: a.id } });
  });

  // --- The search plan, the jobs feed and the salary picture ----------------
  await check("a search plan saves as a patch and refuses a currency that is not a code", async () => {
    await planData.setSearchPlan(a.id, { titles: ["product manager"], locations: ["remote"], salaryFloor: 150000, salaryCurrency: "usd", weeklyApplications: 5 });
    await planData.setSearchPlan(a.id, { companies: ["Feedco"] });
    const plan = await planData.getSearchPlan(a.id);
    ok(plan.exists && plan.titles[0] === "product manager" && plan.companies[0] === "Feedco", JSON.stringify(plan));
    ok(plan.salaryCurrency === "USD" && plan.weeklyApplications === 5, "a field left out was lost");
    await refuses(planData.setSearchPlan(a.id, { salaryCurrency: "dollars" }), /three-letter/);
    ok(!(await planData.getSearchPlan(b.id)).exists, "another person sees a plan");
  });

  // Something in Me for the feed's score to find.
  await me.createRole(a.id, { company: "Earlier", title: "Product Manager", background: "Ran the roadmap and the experimentation programme." });
  const feedCompany = await db.company.create({ data: { userId: a.id, name: "Feedco" } });
  const feedWatch = await db.companyWatch.create({
    data: { userId: a.id, companyId: feedCompany.id, provider: "LEVER", slug: `feedco-${stamp}` },
  });
  const onBoardAlready = await pipeline.createApplication(a.id, {
    company: "Feedco",
    roleTitle: "Product Manager, Core",
    jobUrl: `https://jobs.lever.co/feedco-${stamp}/core`,
  });
  const roles = [
    { externalId: "r1", title: "Senior Product Manager", url: `https://jobs.lever.co/feedco-${stamp}/r1`, location: "Remote", workMode: "Remote", salaryRange: "USD 160000–190000 / per-year-salary", postedAt: new Date(), description: "Own the roadmap. Roadmap and experimentation." },
    { externalId: "r2", title: "Product Manager", url: `https://jobs.lever.co/feedco-${stamp}/r2`, location: "Remote", workMode: "", salaryRange: "$90k-$110k", postedAt: new Date(), description: "" },
    { externalId: "r3", title: "Staff Engineer", url: `https://jobs.lever.co/feedco-${stamp}/r3`, location: "Remote", workMode: "", salaryRange: "", postedAt: new Date(), description: "" },
    { externalId: "r4", title: "Product Manager, Core", url: `https://jobs.lever.co/feedco-${stamp}/core`, location: "Remote", workMode: "", salaryRange: "", postedAt: new Date(), description: "" },
  ];
  const feedWatchView = { id: feedWatch.id, companyId: feedCompany.id, provider: "LEVER", company: { name: "Feedco" } };

  await check("a board read adds only plan matches, once, and links a role already on the board", async () => {
    const first = await feedData.recordFromBoard(a.id, feedWatchView, roles.map((r) => ({ ...r })), { fallback: null });
    ok(first.added === 3, `added ${first.added}, expected the three product roles`);
    const again = await feedData.recordFromBoard(a.id, feedWatchView, roles.map((r) => ({ ...r })), { fallback: null });
    ok(again.added === 0, "a second read re-added roles");
    const linked = await db.feedItem.findFirst({ where: { userId: a.id, externalId: "r4" } });
    ok(linked.status === "CAPTURED" && linked.applicationId === onBoardAlready.id, "a role on the board arrived as new");
    const low = await db.feedItem.findFirst({ where: { userId: a.id, externalId: "r2" } });
    ok(low.belowFloor && low.salaryMax === 110000, "the floor was not applied");
  });

  await check("the feed lists best first, and another person cannot see or act on it", async () => {
    const list = await feedData.listFeed(a.id);
    ok(list.items.length === 2 && list.items[0].externalId === "r1", JSON.stringify(list.items.map((i) => [i.externalId, i.score])));
    ok((await feedData.listFeed(b.id)).items.length === 0, "another person sees the feed");
    const stolen = await feedData.triage(b.id, [list.items[0].id], "capture");
    ok(stolen.missing.length === 1 && stolen.changed.length === 0, "another person captured a feed row");
    const viaTool = await tool("list_job_feed")(a, {});
    ok(viaTool.items.length === 2, "list_job_feed disagrees with listFeed");
  });

  await check("capturing a feed row puts it on the board once, and dismissing sticks", async () => {
    const [top, other] = (await feedData.listFeed(a.id)).items;
    const captured = await feedData.triage(a.id, [top.id], "capture");
    ok(captured.changed[0]?.status === "CAPTURED", JSON.stringify(captured));
    const app = await db.application.findUnique({ where: { id: captured.changed[0].applicationId } });
    ok(app.roleTitle === "Senior Product Manager" && app.jobDescription.includes("roadmap"), "the posting did not come with it");
    const twice = await feedData.triage(a.id, [top.id], "capture");
    ok(twice.linked.length === 1, "a second capture made a second application");
    await feedData.triage(a.id, [other.id], "dismiss");
    ok((await feedData.listFeed(a.id)).items.length === 0, "a dismissed or captured row is still in the daily list");
    await feedData.triage(a.id, [other.id], "restore");
    ok((await feedData.listFeed(a.id)).items.length === 1, "restore did not bring it back");
  });

  await check("salary picture reads postings, the feed and offers, and leaves archived jobs out", async () => {
    const withRange = await pipeline.createApplication(a.id, { company: "Payco", roleTitle: "Product Manager", salaryRange: "$150k-$170k" });
    await offers.recordOffer(a.id, withRange.id, { baseAmount: 165000, currency: "USD" });
    const binned = await pipeline.createApplication(a.id, { company: "Binco", roleTitle: "Product Manager", salaryRange: "$900k-$990k" });
    await db.application.update({ where: { id: binned.id }, data: { archivedAt: new Date() } });
    const picture = await salaryData.salaryPicture(a.id, { title: "product manager" });
    ok(picture.sources.postings >= 1 && picture.sources.offers === 1 && picture.sources.feed >= 1, JSON.stringify(picture.sources));
    ok(!JSON.stringify(picture).includes("990"), "an archived application's range is in the picture");
    ok((await salaryData.salaryPicture(b.id)).groups.length === 0, "another person sees the picture");
    const briefing = await offers.offerBriefing(a.id, withRange.id);
    ok(briefing.comparables.count >= 1 && !briefing.comparables.groups.some((g) => g.offers.some((o) => o.company === "Payco")), "offer_briefing comparables are wrong");
  });

  await check("an archived company's feed rows drop out of every list", async () => {
    await db.company.update({ where: { id: feedCompany.id }, data: { archivedAt: new Date() } });
    ok((await feedData.listFeed(a.id, { status: "ALL" })).items.length === 0, "an archived company's roles are listed");
    ok((await feedData.newSince(a.id, new Date(0))).length === 0, "the digest would mail an archived company's role");
    await db.company.update({ where: { id: feedCompany.id }, data: { archivedAt: null } });
  });

  await check("the week against the plan counts what was sent", async () => {
    await pipeline.createApplication(a.id, { company: "Weekco", roleTitle: "Product Manager", stage: "APPLIED" });
    const week = await planData.planWeek(a.id);
    ok(week.sent.actual >= 1 && week.sent.target === 5, JSON.stringify(week.sent));
    ok(week.lines.length > 0 && week.plan.exists, "no retro lines");
  });

  await check("the plan is in the export file", async () => {
    const file = await transfer.exportWorkspace(a.id);
    ok(file.data.searchPlans?.length === 1, "searchPlans missing from the export");
  });

  await check("only one claimant wins a job lease, and a cadence holds it after a run", async () => {
    const name = `probe-${stamp}`;
    const [x, y] = await Promise.all([scheduled.claimJob(name, 60_000, "x"), scheduled.claimJob(name, 60_000, "y")]);
    ok(x !== y, `both or neither claimed: ${x} ${y}`);
    await scheduled.releaseJob(name, x ? "x" : "y");
    ok(!(await scheduled.claimJob(name, 60_000, "z")), "claimed again inside its cadence");
    ok(await scheduled.claimJob(name, 0, "cron"), "a cron claim with no cadence was refused after release");
    await db.jobLease.delete({ where: { name } });
  });

  await check("list_schedule refuses a date it cannot read in words, and get_interview a missing id", async () => {
    const schedule = await load("data/schedule.ts");
    await refuses(schedule.listSchedule(a.id, "next monday", "2026-12-31"), /"next monday" is not a date/);
    const { dispatchTool } = await load("mcp/dispatch.ts");
    const user = await db.user.findUnique({ where: { id: a.id } });
    const ctx = { userId: a.id, user, connectionId: "", connectionName: "probe", scope: "FULL", baseUrl: "http://probe.invalid" };
    await refuses(dispatchTool("get_interview", { id: "no-such-interview" }, ctx), /No interview with id/);
    await refuses(dispatchTool("list_revisions", { kind: "nonsense", record_id: "x" }, ctx), /kind is "RESUME" or "ROLE"/);
  });

  await check("row-level security: inside a tenant, a query with no userId filter sees only the caller's rows", async () => {
    const { asTenant, tenantReady } = await load("db.ts");
    if (!(await tenantReady())) throw new Error("hired_tenant is not usable on this database; run the migrations as a role that can create roles");
    await pipeline.createApplication(a.id, { company: "RLS A", roleTitle: "Mine" });
    await pipeline.createApplication(b.id, { company: "RLS B", roleTitle: "Theirs" });
    const seen = await asTenant(a.id, () => db.application.findMany({ select: { userId: true } }));
    ok(seen.length > 0 && seen.every((row) => row.userId === a.id), `saw ${new Set(seen.map((r) => r.userId)).size} owners`);
    await refuses(asTenant(a.id, () => db.task.create({ data: { userId: b.id, title: "planted" } })), /row-level security|policy/i);
    // An interactive transaction, a batch one and a raw query all run as the tenant too.
    const inTx = await asTenant(a.id, () => db.$transaction(async (tx) => tx.company.count()));
    ok(inTx === (await db.company.count({ where: { userId: a.id } })), `transaction counted ${inTx}`);
    const [batch] = await asTenant(a.id, () => db.$transaction([db.application.count()]));
    ok(batch === (await db.application.count({ where: { userId: a.id } })), `batch counted ${batch}`);
    const raw = await asTenant(a.id, () => db.$queryRaw`SELECT count(*)::int AS n FROM "Application" WHERE "userId" = ${b.id}`);
    ok(raw[0].n === 0, "a raw query read another person's rows");
    // Outside a tenant nothing changes: the instance still counts everybody.
    ok((await db.application.count({ where: { userId: b.id } })) > 0, "the owner role lost sight of rows");
  });

  await check("search by meaning: indexes by hash, fuses with words, stays per person, and is off by default", async () => {
    const semantic = await load("data/semantic.ts");
    const { createServer } = await import("node:http");
    // A stand-in provider: bag of words hashed into 32 dimensions, with two
    // words folded together so "revenue" means "ARR" and nothing else does.
    const same = { revenue: "arr", arr: "arr" };
    let calls = 0;
    const vectorFor = (text) => {
      const v = new Array(32).fill(0);
      for (const raw of text.toLowerCase().match(/[a-z]+/g) ?? []) {
        const word = same[raw] ?? raw;
        let h = 0;
        for (const ch of word) h = (h * 31 + ch.charCodeAt(0)) % 32;
        v[h] += 1;
      }
      return v;
    };
    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        calls += 1;
        const { input } = JSON.parse(body);
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ data: input.map((text, index) => ({ index, embedding: vectorFor(text) })) }));
      });
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
    try {
      const role = await me.createRole(a.id, { company: "Meaning Co", title: "Growth lead", background: "Doubled ARR in a year.\n\nHired four people." });
      await me.createRole(b.id, { company: "Other Co", title: "Theirs", background: "Revenue revenue revenue." });
      const off = await me.searchMe(a.id, "grew revenue", 10, { meaning: true });
      ok(off.every((hit) => hit.via === undefined), "via appeared with search by meaning off");

      // A member may not point it at a private address; an admin may.
      let refused = false;
      await semantic.setSemanticSearch(a.id, { baseUrl, model: "probe" }).catch(() => (refused = true));
      ok(refused, "a member pointed search by meaning at 127.0.0.1");
      await db.user.update({ where: { id: a.id }, data: { role: "ADMIN" } });
      const on = await semantic.setSemanticSearch(a.id, { baseUrl, model: "probe" });
      await db.user.update({ where: { id: a.id }, data: { role: "MEMBER" } });
      ok(on.set && on.passages > 0 && on.pending === 0, JSON.stringify(on));

      const hits = await me.searchMe(a.id, "grew revenue", 10, { meaning: true });
      const found = hits.find((hit) => hit.id === role.id);
      ok(found && found.via !== "words", `the ARR role did not come back by meaning: ${JSON.stringify(hits.map((h) => [h.title, h.via]))}`);
      ok(!hits.some((hit) => hit.title === "Theirs @ Other Co"), "another person's passage came back");
      ok((await db.meChunk.count({ where: { userId: b.id } })) === 0, "the other person was indexed");
      const words = await me.searchMe(a.id, "grew revenue", 10);
      ok(words.every((hit) => hit.via === undefined), "a words-only caller got meaning hits");

      // Unchanged text is not embedded again; a changed role is, alone.
      const before = calls;
      await me.searchMe(a.id, "anything", 5, { meaning: true });
      ok(calls === before + 1, `an unchanged index was re-embedded (${calls - before} calls)`);
      await me.updateRole(a.id, role.id, { background: "Doubled ARR in a year.\n\nHired five people." });
      const view = await semantic.getSemanticSearch(a.id);
      ok(view.pending >= 1, "an edited role was not marked for re-indexing");

      const cleared = await semantic.clearSemanticSearch(a.id);
      ok(!cleared.set && (await db.meChunk.count({ where: { userId: a.id } })) === 0, "turning it off left passages behind");
    } finally {
      server.close();
      await db.user.update({ where: { id: a.id }, data: { role: "MEMBER" } });
    }
  });

  await check("the menus' language is the person's choice, else the browser's, and only known languages are stored", async () => {
    const { resolveLocale, translator } = await load("i18n.ts");
    ok(resolveLocale("", "de-CH,de;q=0.9,en;q=0.8") === "de", "the browser's German was ignored");
    ok(resolveLocale("fr", "de") === "fr", "a stored choice lost to the browser");
    ok(resolveLocale("", "ja,zh") === "en", "an unspoken browser language did not fall back to English");
    ok(translator("es")("stage.round", { round: 2 }) === "Ronda 2", "a value was not filled in");
    ok(translator("de")("date.overdue", { days: 1200 }) === "1.200 T überfällig", "a number was not formatted for the language");
    ok(translator("fr").n("today.outbox.messages", 1) !== translator("fr").n("today.outbox.messages", 2), "one and other came out the same");
    await me.setLanguage(a.id, "ES");
    ok((await me.chromeProfile(a.id)).language === "es", "the language was not stored lower-case");
    let refused = false;
    await me.setLanguage(a.id, "klingon").catch(() => (refused = true));
    ok(refused, "an unknown language was stored");
    await me.setLanguage(a.id, "");
  });

  await check("row-level security: after the boot step, every table with a userId column has the policy", async () => {
    // What every start does after the migrations, so a table added later is covered.
    const { applyTenantPolicies } = await load("bootstrap.ts");
    ok((await applyTenantPolicies()) > 40, "the boot step covered almost nothing");
    const missing = await db.$queryRaw`
      SELECT c.table_name FROM information_schema.columns c
      JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
      WHERE c.table_schema = current_schema() AND c.column_name = 'userId'
        AND NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.tablename = c.table_name AND p.policyname = 'hired_tenant_rows')`;
    ok(missing.length === 0, `no policy on ${missing.map((r) => r.table_name).join(", ")}: hired_apply_tenant_policies() skipped them`);
  });

  await check("tools dispatched for a member run as that member; admin tools still see the instance", async () => {
    const { dispatchTool } = await load("mcp/dispatch.ts");
    const ctx = (user) => ({ userId: user.id, user, connectionId: "probe", connectionName: "Probe", scope: "FULL", baseUrl: "http://probe.invalid" });
    const listed = await dispatchTool("list_applications", {}, ctx(a));
    ok(listed.ok && JSON.stringify(listed.result).includes("Mine") && !JSON.stringify(listed.result).includes("Theirs"), "list_applications");
    const found = await dispatchTool("search_me", { query: "anything" }, ctx(a));
    ok(found.ok, "search_me failed under row-level security");
    const admin = await db.user.update({ where: { id: a.id }, data: { role: "ADMIN" } });
    const stats = await dispatchTool("admin_instance_stats", { days: 7 }, ctx(admin));
    await db.user.update({ where: { id: a.id }, data: { role: "MEMBER" } });
    ok(stats.ok && stats.result.applications >= 2 && stats.result.usage.series.length === 7, JSON.stringify(stats).slice(0, 200));
  });

  await check("the waitlist is closed on an instance with no site and no signups", async () => {
    const signups = await db.waitlistSignup.count();
    const landing = await db.setting.findUnique({ where: { key: "landing_url" } });
    if (signups === 0 && !landing?.value) ok((await waitlist.waitlistIsOpen()) === false, "open with nothing in front of it");
  });
} finally {
  await db.user.deleteMany({ where: { id: { in: made } } });
  await db.$disconnect();
}

for (const failure of failures) console.error(`FAIL ${failure}`);
console.log(`${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
