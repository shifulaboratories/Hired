/**
 * How long the main screens take, against a running instance and a workspace
 * big enough to show where the time goes.
 *
 *   DATABASE_URL=postgresql://…/hired_bench node tools/bench.mjs seed
 *   DATABASE_URL=postgresql://…/hired_bench node tools/bench.mjs run http://localhost:3000
 *
 * `seed` makes one account, bench@bench.invalid, with the sample workspace plus
 * 150 applications whose postings are 8,000 characters each (the size a real
 * capture lands at), a contact and a handful of activities on each, and prints
 * a session token. `run` fetches each screen ten times with that token and
 * prints the median and p95 time to the last byte and the size of the HTML.
 *
 * It REFUSES any database whose name does not contain "bench", because it
 * creates an account and fills it. Run it against a production build
 * (`npm run build && npm start`): dev-mode numbers measure the compiler.
 *
 * The numbers it printed before and after each speed change are in
 * .claude/DECISIONS.md, so a later change can be compared on the same seed.
 */
import { createJiti } from "jiti";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dbName = new URL(process.env.DATABASE_URL ?? "postgresql://x/none").pathname.slice(1);
if (!dbName.includes("bench")) {
  console.error(`Refusing to run against "${dbName}": the bench only touches a database whose name contains "bench".`);
  process.exit(2);
}

const jiti = createJiti(import.meta.url, { alias: { "@": path.join(root, "src") }, interopDefault: true });
const load = (file) => jiti.import(path.join(root, "src/lib", file));
const { db } = await load("db.ts");

const EMAIL = "bench@bench.invalid";
const SCREENS = [
  "/",
  "/applications",
  "/applications?view=list",
  "/applications?view=calendar",
  "/crm/companies",
  "/crm/contacts",
  "/me",
  "/tasks",
];

async function seed() {
  const pipeline = await load("data/pipeline.ts");
  const sample = await load("data/sample.ts");
  const old = await db.user.findUnique({ where: { email: EMAIL } });
  if (old) await db.user.delete({ where: { id: old.id } });
  const user = await db.user.create({
    data: { email: EMAIL, name: "Bench", passwordHash: "x", isActive: true },
  });
  await sample.loadSampleWorkspace(user.id);

  const posting = "Responsibilities and requirements for the role. ".repeat(170).slice(0, 8000);
  const stages = ["WISHLIST", "APPLIED", "APPLIED", "INTERVIEWING", "OFFER", "LOST"];
  for (let i = 0; i < 150; i += 1) {
    const application = await pipeline.createApplication(user.id, {
      company: `Company ${i % 60}`,
      companyWebsite: `https://company${i % 60}.example`,
      roleTitle: `Role ${i}`,
      stage: stages[i % stages.length],
      jobDescription: posting,
      notes: `Notes for ${i}`,
      location: "Remote",
    });
    await db.application.update({
      where: { id: application.id },
      data: { nextFollowUpAt: new Date(Date.now() + ((i % 21) - 10) * 86_400_000) },
    });
    const contact = await pipeline.createContact(user.id, {
      name: `Person ${i}`,
      company: `Company ${i % 60}`,
      applicationId: application.id,
    });
    await db.activity.createMany({
      data: Array.from({ length: 6 }, (_, n) => ({
        userId: user.id,
        applicationId: application.id,
        contactId: n === 0 ? contact.id : null,
        type: "NOTE",
        body: `Something happened, number ${n}`,
        occurredAt: new Date(Date.now() - (n + i) * 3_600_000),
      })),
    });
    await pipeline.createTask(user.id, {
      title: `Task for ${i}`,
      dueAt: new Date(Date.now() + ((i % 14) - 7) * 86_400_000).toISOString(),
      applicationId: application.id,
    });
  }

  const token = `bench-${Date.now().toString(36)}`;
  await db.session.create({
    data: { token, userId: user.id, expiresAt: new Date(Date.now() + 7 * 86_400_000) },
  });
  console.log(token);
}

async function run(base) {
  const user = await db.user.findUnique({ where: { email: EMAIL } });
  if (!user) throw new Error("Seed first.");
  const session = await db.session.findFirst({
    where: { userId: user.id, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
  });
  if (!session) throw new Error("No live bench session. Seed again.");
  const headers = { cookie: `hired_session=${session.token}` };

  console.log("screen".padEnd(32), "p50 ms".padStart(8), "p95 ms".padStart(8), "HTML kB".padStart(9));
  for (const screen of SCREENS) {
    // Two warm-ups, so the first request's compile and cold caches are not
    // what gets measured.
    for (let i = 0; i < 2; i += 1) await (await fetch(base + screen, { headers })).text();
    const times = [];
    let bytes = 0;
    for (let i = 0; i < 10; i += 1) {
      const start = performance.now();
      const response = await fetch(base + screen, { headers, redirect: "manual" });
      const body = await response.text();
      times.push(performance.now() - start);
      bytes = body.length;
      if (response.status !== 200) throw new Error(`${screen} answered ${response.status}`);
    }
    times.sort((a, b) => a - b);
    const p = (q) => times[Math.min(times.length - 1, Math.floor(q * times.length))].toFixed(0);
    console.log(screen.padEnd(32), p(0.5).padStart(8), p(0.95).padStart(8), (bytes / 1024).toFixed(0).padStart(9));
  }
}

try {
  const [command, base] = process.argv.slice(2);
  if (command === "seed") await seed();
  else if (command === "run") await run(base ?? "http://localhost:3000");
  else console.error("Usage: node tools/bench.mjs seed | run <base url>");
} finally {
  await db.$disconnect();
}
