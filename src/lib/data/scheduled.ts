import { db } from "@/lib/db";
import { SETTING_KEYS, getSettings, setSetting, type InstanceSettings } from "@/lib/settings";

/**
 * Whether anything outside the app is actually calling it on a schedule.
 *
 * This app runs no timers: the digest and the background sweeps happen when a
 * scheduler the self-hoster sets up calls /api/digest/<token> or
 * /api/sweep/<token>. No deploy path ships that scheduler. So a switch that
 * says "send me a Monday summary" or "watch this board" was a promise the
 * instance could not see itself breaking — the first one on the hosted
 * instance had never run, and nothing anywhere said so.
 *
 * The routes stamp a clock when they run. This file reads those clocks back as
 * one answer per job: is a token set at all, when did a call last arrive, and
 * is that recent enough to call the job scheduled. Every screen and tool that
 * offers a scheduled feature asks here, so "it will happen" is only ever said
 * when something has been seen to happen.
 *
 * Like system.ts, nothing here is anyone's content: it is the instance talking
 * about itself, so it takes no userId. The clocks are Setting rows of the same
 * bookkeeping kind as archive_swept_at, and listVariables hides them the same
 * way.
 */

export const JOBS = ["digest", "boards", "postings", "mail", "push", "backups"] as const;
export type Job = (typeof JOBS)[number];

const CLOCK: Record<Job, string> = {
  digest: SETTING_KEYS.digestRanAt,
  boards: SETTING_KEYS.boardsRanAt,
  postings: SETTING_KEYS.postingsRanAt,
  mail: SETTING_KEYS.mailRanAt,
  push: SETTING_KEYS.pushRanAt,
  backups: SETTING_KEYS.backupsRanAt,
};

/**
 * How long without a call before a job counts as not running. Each is a few
 * times the cadence the admin help text asks for — hourly for the digest and
 * the mail, every few hours for boards, daily for postings — so one missed run
 * is not an alarm and a dead scheduler is.
 */
const STALE_AFTER_HOURS: Record<Job, number> = {
  digest: 6,
  boards: 24,
  postings: 72,
  mail: 6,
  push: 6,
  backups: 6,
};

const WHAT: Record<Job, string> = {
  digest: "the digest address",
  boards: "the board sweep",
  postings: "the posting sweep",
  mail: "the mail sweep",
  push: "the phone reminder sweep",
  backups: "the backup sweep",
};

export type ScheduleState = {
  job: Job;
  /** A token is set, so the address answers at all. */
  enabled: boolean;
  lastRunAt: Date | null;
  /** Called recently enough to rely on. */
  running: boolean;
  /** One sentence for a person, empty when there is nothing to say. */
  note: string;
};

/** Stamp a job's clock. Called by the routes after a run, never before. */
export async function recordJobRun(job: Job, at = new Date()) {
  await setSetting(CLOCK[job], String(at.getTime()));
}

export async function scheduleStates(settings?: InstanceSettings): Promise<Record<Job, ScheduleState>> {
  const [resolved, rows] = await Promise.all([
    settings ?? getSettings(),
    db.setting.findMany({ where: { key: { in: Object.values(CLOCK) } } }),
  ]);
  const stamped = new Map(rows.map((row) => [row.key, Number.parseInt(row.value, 10)]));
  const now = Date.now();
  const out = {} as Record<Job, ScheduleState>;
  for (const job of JOBS) {
    // In-app jobs (src/lib/jobs.ts) count as a scheduler of their own; the
    // tokens are for an outside cron, which still works alongside.
    const enabled =
      resolved.backgroundJobs || Boolean(job === "digest" ? resolved.digestToken : resolved.sweepToken);
    const ms = stamped.get(CLOCK[job]);
    const lastRunAt = ms && Number.isFinite(ms) ? new Date(ms) : null;
    const running =
      enabled && lastRunAt !== null && now - lastRunAt.getTime() < STALE_AFTER_HOURS[job] * 3_600_000;
    out[job] = { job, enabled, lastRunAt, running, note: noteFor(job, enabled, lastRunAt, running) };
  }
  return out;
}

export async function scheduleState(job: Job): Promise<ScheduleState> {
  return (await scheduleStates())[job];
}

function noteFor(job: Job, enabled: boolean, lastRunAt: Date | null, running: boolean): string {
  if (running) return "";
  if (!enabled) {
    return `Nothing is scheduled on this instance: in-app jobs are off and ${WHAT[job]} has no token, so this will not happen on its own until whoever runs it turns one on.`;
  }
  if (!lastRunAt) {
    return `${WHAT[job][0].toUpperCase()}${WHAT[job].slice(1)} has not run on this instance yet. In-app jobs start a few minutes after the server does.`;
  }
  return `${WHAT[job][0].toUpperCase()}${WHAT[job].slice(1)} last ran ${lastRunAt.toISOString().slice(0, 10)}, so the scheduler that calls it has probably stopped.`;
}

// ---------------------------------------------------------------------------
// Leases: the lock that lets the in-app scheduler run on several replicas
// ---------------------------------------------------------------------------

/** How long a claim holds before another replica may take the job over. */
export const LEASE_MS = 10 * 60 * 1000;

/**
 * Claim a job, or learn that somebody else has it or ran it recently enough.
 *
 * One conditional UPDATE. Postgres re-checks the WHERE after waiting on the
 * row lock, so when two replicas race only one UPDATE touches the row and only
 * that one gets `true`. `everyMs` of zero skips the "ran recently" half, which
 * is what the cron routes pass: an outside scheduler decides its own cadence,
 * and the lease only keeps it from overlapping a run already going.
 *
 * Instance-level, like the clocks above. No userId, because a lease is about
 * the instance, never about anyone's content.
 */
export async function claimJob(name: string, everyMs: number, holder: string, now = new Date()): Promise<boolean> {
  await db.jobLease.createMany({
    data: [{ name, lockedUntil: new Date(0) }],
    skipDuplicates: true,
  });
  const due = new Date(now.getTime() - everyMs);
  const claimed = await db.jobLease.updateMany({
    where: {
      name,
      lockedUntil: { lt: now },
      ...(everyMs > 0 ? { OR: [{ lastRunAt: null }, { lastRunAt: { lt: due } }] } : {}),
    },
    data: { lockedUntil: new Date(now.getTime() + LEASE_MS), lockedBy: holder },
  });
  return claimed.count === 1;
}

/**
 * Keep a claim while its job is still working. A lease that ran out under a
 * slow sweep — the mail sweep reads every connected mailbox in turn — let a
 * second replica claim the same job and run it alongside the first, so the
 * holder renews it on a timer until it releases. Only the holder can: a lease
 * somebody else has since taken is left alone, and this returns false.
 */
export async function extendJob(name: string, holder: string, now = new Date()): Promise<boolean> {
  const { count } = await db.jobLease.updateMany({
    where: { name, lockedBy: holder, lockedUntil: { gte: now } },
    data: { lockedUntil: new Date(now.getTime() + LEASE_MS) },
  });
  return count === 1;
}

/** Let go of a claim. A failed run still counts as a run, so it is not retried every tick. */
export async function releaseJob(name: string, holder: string, error = "") {
  const now = new Date();
  await db.jobLease.updateMany({
    where: { name, lockedBy: holder },
    data: { lockedUntil: now, lastRunAt: now, lastError: error.slice(0, 500) },
  });
}

/** Every lease, for admin_health and the jobs screen. */
export async function listLeases() {
  return db.jobLease.findMany({ orderBy: { name: "asc" } });
}
