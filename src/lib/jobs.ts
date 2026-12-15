import { hostname } from "node:os";
import { randomBytes } from "node:crypto";
import { runDigestSweep } from "@/lib/data/digest";
import { sweepCompanyWatches, sweepPostings } from "@/lib/data/watch";
import { sweepMailForEveryone } from "@/lib/data/mail-sweep";
import { sweepPushReminders } from "@/lib/data/push";
import { sweepBackups } from "@/lib/data/backups";
import { logLine, recordSystemEvent } from "@/lib/data/system";
import {
  LEASE_MS,
  claimJob,
  extendJob,
  recordJobRun,
  releaseJob,
  type Job,
} from "@/lib/data/scheduled";
import { getSettings } from "@/lib/settings";

/**
 * The scheduled jobs, run inside the app.
 *
 * This reverses a logged decision. Until December 2026 the app ran no timers
 * at all: the digest and the sweeps happened only when a scheduler outside the
 * app called /api/digest/<token> or /api/sweep/<token>, because a replica that
 * quietly became the one doing everybody's background work would break the
 * stateless transport. In practice nobody set that scheduler up — the hosted
 * instance's own posting sweep had never run — so every feature that waited on
 * it (digests, board watches, the jobs feed, the mail sweep) was a promise the
 * instance did not keep.
 *
 * What makes the timer safe now is the same thing that made the old argument:
 * no state in the process. Each tick asks Postgres, one job at a time, for a
 * lease (data/scheduled.ts `claimJob`): a conditional UPDATE that exactly one
 * replica can win. The winner runs the job and stamps the same clock the cron
 * routes stamp; every other replica sees zero rows and moves on. A replica that
 * dies mid-run leaves a lease that expires after ten minutes. Nothing about the
 * MCP transport changes — it still re-resolves its user on every POST.
 *
 * The cron routes keep working, and take the same lease, so an instance with
 * both an outside scheduler and this one never runs a job twice at once. The
 * whole thing is a Setting (`background_jobs`, on by default), never an env var.
 *
 * Each job's own throttles still decide who is due: a watch is read at most
 * every six hours, a posting every three days, a mailbox hourly and a digest
 * once a day per person. The cadences below are how often to ASK.
 */

type ScheduledJob = { name: Job; everyMs: number; run: () => Promise<unknown> };

const MINUTE = 60_000;

export const SCHEDULED_JOBS: ScheduledJob[] = [
  // Hourly-safe by design: each person's digest is stamped with their civil
  // day. Every half hour so an 8am digest goes out by 8:30, not 8:59.
  { name: "digest", everyMs: 30 * MINUTE, run: () => runDigestSweep() },
  // Fills the jobs feed as a side effect of reading each board.
  { name: "boards", everyMs: 60 * MINUTE, run: () => sweepCompanyWatches() },
  { name: "postings", everyMs: 6 * 60 * MINUTE, run: () => sweepPostings() },
  { name: "mail", everyMs: 30 * MINUTE, run: () => sweepMailForEveryone() },
  // Once per civil day per person for the summary, once per round for an
  // interview reminder; both claimed before sending, so hourly is safe.
  { name: "push", everyMs: 60 * MINUTE, run: () => sweepPushReminders() },
  // Each destination's own cadence decides who is due.
  { name: "backups", everyMs: 60 * MINUTE, run: () => sweepBackups() },
];

/** How often a running job renews its lease: well inside the lease's length. */
const RENEW_MS = Math.floor(LEASE_MS / 3);

/** How often a replica wakes to ask whether anything is due. */
const TICK_MS = 5 * MINUTE;
/** The first look, a little after boot so migrations and bootstrap settle. */
const FIRST_TICK_MS = 90 * 1000;

/** Who holds a lease, in a form an admin can read in a row. */
export const HOLDER = `${hostname()}:${process.pid}:${randomBytes(3).toString("hex")}`;

let started = false;
let running = false;

/**
 * Start the timer, once per process. Called from src/instrumentation.ts after
 * bootstrap. The timers are unref'd so they never hold a process open.
 */
export function startScheduler() {
  if (started) return;
  started = true;
  setTimeout(() => void tick(), FIRST_TICK_MS).unref?.();
  setInterval(() => void tick(), TICK_MS).unref?.();
}

export type TickReport = { ran: string[]; failed: string[]; off: boolean };

/**
 * One pass over the jobs. Serially, never in parallel, for the reason the
 * sweep route gives: they all make outbound requests, and several at once
 * from one instance is the burst that gets its address rate-limited. A tick
 * still running when the next one fires is skipped rather than stacked.
 */
export async function tick(now = new Date()): Promise<TickReport> {
  const report: TickReport = { ran: [], failed: [], off: false };
  if (running) return report;
  running = true;
  try {
    const settings = await getSettings();
    if (!settings.backgroundJobs) return { ...report, off: true };
    for (const job of SCHEDULED_JOBS) {
      if (!(await claimJob(job.name, job.everyMs, HOLDER, now))) continue;
      // Renew the lease while the job works, so a slow run is never claimed
      // out from under itself by another replica.
      const renew = setInterval(() => void extendJob(job.name, HOLDER).catch(() => {}), RENEW_MS);
      renew.unref?.();
      try {
        await job.run();
        await recordJobRun(job.name);
        await releaseJob(job.name, HOLDER);
        report.ran.push(job.name);
      } catch (error) {
        const message = error instanceof Error ? error.message : "That job failed.";
        await releaseJob(job.name, HOLDER, message);
        // The lease row keeps the last error for admin_health; this puts it in
        // admin_recent_errors beside everything else that broke, with a time.
        await recordSystemEvent({ source: "jobs", message: `The ${job.name} job failed: ${message}`, detail: job.name });
        report.failed.push(job.name);
      } finally {
        clearInterval(renew);
      }
    }
  } catch (error) {
    // No database for a moment is not a reason to crash the server. The next
    // tick tries again. The table may be what is down, so this goes to the log.
    logLine("ERROR", "jobs", `A scheduler tick failed: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    running = false;
  }
  return report;
}
