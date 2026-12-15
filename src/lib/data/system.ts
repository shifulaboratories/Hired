import type { SystemEventLevel } from "@prisma/client";
import { db } from "@/lib/db";
import {
  billingIsConfigured,
  emailIsConfigured,
  getSettings,
  type InstanceSettings,
} from "@/lib/settings";
import { listLeases, scheduleStates, type Job } from "@/lib/data/scheduled";

/**
 * Whether the instance is working, and what broke when it wasn't.
 *
 * Note the shape of this file against me.ts, resumes.ts and pipeline.ts.
 * Those take `userId` first because they touch one person's content and the
 * compiler has to reject a call site that forgets. Nothing here is anyone's
 * content — it is the instance talking about itself — so it follows users.ts
 * and waitlist.ts instead: no `userId`, and only admins can reach it. That is
 * the same distinction those files already draw, not a new exception.
 *
 * Two halves:
 *
 *   `recordSystemEvent` writes what happened. Call it from the edges that can
 *   fail quietly — the Stripe webhook, an email send, a tool call, a page that
 *   threw.
 *
 *   `instanceHealth` reads the current state. Live checks where a live check is
 *   possible (can we reach the database, are migrations applied) and "when did
 *   this last work" from the event stream where it isn't — you cannot ping
 *   Stripe to ask whether it is still delivering your webhooks, you can only
 *   notice that one arrived recently.
 */

/** How long a row lives before `sweepSystemEvents` removes it. */
const RETENTION_DAYS = 30;

/** Long enough to diagnose, short enough that nothing pastes a payload in. */
const DETAIL_LIMIT = 300;

/**
 * Every part of the app that records events, as a runtime list.
 *
 * A list rather than a bare union because `admin_recent_errors` publishes these
 * as an enum an assistant can filter on, and a hand-copied enum drifts: it was
 * four sources behind before anybody noticed. Add one here and the tool's
 * schema, its docs page and this type all follow.
 */
export const SYSTEM_EVENT_SOURCES = [
  "stripe.webhook",
  "billing.sync",
  "email.send",
  "google.signin",
  "google.data",
  "microsoft.data",
  "mcp.tool",
  "mcp.origin",
  /// One line per message a member sent from their own mailbox. The provider,
  /// and nothing else — never the recipient, the subject or the body.
  "outbound.send",
  /// A REST API call (/api/v1) whose tool threw. The tool name, never the arguments.
  "api",
  /// A scheduled backup to somebody's Drive or Dropbox that failed.
  "backup",
  /// A scheduled job (src/lib/jobs.ts) that threw. The job's name, never what it was working on.
  "jobs",
  /// A webhook that could not be delivered to, or that switched itself off. The hook's id, never its URL.
  "webhook",
  /// A page, server action or route that threw and nothing else caught: src/instrumentation.ts
  /// onRequestError. The route's pattern, never the address with its ids.
  "app",
] as const;

export type SystemEventSource = (typeof SYSTEM_EVENT_SOURCES)[number];

/**
 * Record something the instance did.
 *
 * **Never pass an operation's inputs.** A message produced by a failure is fine
 * — "Resend returned 422", "Missing required argument: role_id". The arguments
 * that produced it are someone's content, and every admin reads this table.
 *
 * This never throws. It is called from catch blocks, including catch blocks
 * around database work, and a logger that fails the request it was logging is
 * worse than no logger.
 */
export async function recordSystemEvent(input: {
  level?: SystemEventLevel;
  source: SystemEventSource;
  message: string;
  detail?: string;
  userEmail?: string;
}) {
  logLine(input.level ?? "ERROR", input.source, input.message, input.detail);
  try {
    await db.systemEvent.create({
      data: {
        level: input.level ?? "ERROR",
        source: input.source,
        message: input.message.slice(0, DETAIL_LIMIT),
        detail: (input.detail ?? "").slice(0, DETAIL_LIMIT),
        userEmail: input.userEmail ?? "",
      },
    });
  } catch {
    // Nothing to do about it here, and nothing worth breaking a request over.
  }
}

/**
 * The same event as one JSON line on the process's own output, so a host's log
 * viewer (Railway's, `docker logs`) can filter by level and source without the
 * database — which matters most when the database is the thing that broke.
 * No address: logs leave the instance's control in a way the table does not.
 */
export function logLine(level: SystemEventLevel, source: string, message: string, detail?: string) {
  const line = JSON.stringify({
    at: new Date().toISOString(),
    level,
    source,
    message: message.slice(0, DETAIL_LIMIT),
    ...(detail ? { detail: detail.slice(0, DETAIL_LIMIT) } : {}),
  });
  if (level === "ERROR") console.error(line);
  else console.log(line);
}

export async function listSystemEvents(options?: {
  limit?: number;
  level?: SystemEventLevel;
  source?: SystemEventSource;
  /** Only what happened to one person's requests. Matched by address, since
   *  a row outlives the account it describes. */
  userEmail?: string;
}) {
  return db.systemEvent.findMany({
    where: {
      ...(options?.level ? { level: options.level } : {}),
      ...(options?.source ? { source: options.source } : {}),
      ...(options?.userEmail ? { userEmail: options.userEmail } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: Math.min(options?.limit ?? 50, 200),
  });
}

/** Drop anything past the retention window. Cheap; call it opportunistically. */
export async function sweepSystemEvents() {
  const cutoff = new Date(Date.now() - RETENTION_DAYS * 86_400_000);
  await db.systemEvent.deleteMany({ where: { createdAt: { lt: cutoff } } });
}

// ---------------------------------------------------------------------------
// Health
// ---------------------------------------------------------------------------

export type HealthStatus = "ok" | "warn" | "down";

export type HealthCheck = {
  key: string;
  label: string;
  status: HealthStatus;
  /** One plain sentence. This is the whole answer for most people. */
  summary: string;
  /** Optional specifics, shown underneath. */
  detail: string;
};

const DAY = 86_400_000;

function ago(date: Date | null): string {
  if (!date) return "never";
  const ms = Date.now() - date.getTime();
  if (ms < 60_000) return "just now";
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)}m ago`;
  if (ms < DAY) return `${Math.floor(ms / 3_600_000)}h ago`;
  return `${Math.floor(ms / DAY)}d ago`;
}

async function lastEvent(source: SystemEventSource, level?: SystemEventLevel) {
  return db.systemEvent.findFirst({
    where: { source, ...(level ? { level } : {}) },
    orderBy: { createdAt: "desc" },
  });
}

/**
 * The database check is also the honest one to run first: if it fails, most of
 * the others cannot be answered, so they say so rather than guessing.
 */
async function checkDatabase(): Promise<HealthCheck & { up: boolean }> {
  const started = Date.now();
  try {
    await db.$queryRaw`SELECT 1`;
    const ms = Date.now() - started;
    return {
      key: "database",
      label: "Database",
      status: ms > 1000 ? "warn" : "ok",
      summary: ms > 1000 ? `Responding slowly — ${ms}ms` : `Responding in ${ms}ms`,
      detail: "",
      up: true,
    };
  } catch (error) {
    return {
      key: "database",
      label: "Database",
      status: "down",
      summary: "Cannot reach the database.",
      detail: error instanceof Error ? error.message.slice(0, DETAIL_LIMIT) : "",
      up: false,
    };
  }
}

/**
 * Migrations apply on boot. A half-applied one is the failure mode where the
 * app is up, looks fine, and every query touching the new column throws — so
 * it is worth naming rather than leaving to be discovered.
 */
async function checkMigrations(): Promise<HealthCheck> {
  try {
    const rows = await db.$queryRaw<{ migration_name: string; failed: boolean }[]>`
      SELECT migration_name,
             (finished_at IS NULL OR rolled_back_at IS NOT NULL) AS failed
      FROM _prisma_migrations
      ORDER BY started_at DESC
      LIMIT 50
    `;
    const bad = rows.filter((row) => row.failed);
    if (bad.length > 0) {
      return {
        key: "migrations",
        label: "Migrations",
        status: "down",
        summary: `${bad.length} did not finish.`,
        detail: bad.map((row) => row.migration_name).join(", "),
      };
    }
    return {
      key: "migrations",
      label: "Migrations",
      status: "ok",
      summary: `${rows.length} applied, latest ${rows[0]?.migration_name ?? "none"}.`,
      detail: "",
    };
  } catch {
    return {
      key: "migrations",
      label: "Migrations",
      status: "warn",
      summary: "Could not read the migration table.",
      detail: "",
    };
  }
}

export async function instanceHealth(): Promise<{
  checks: HealthCheck[];
  errorsLastDay: number;
}> {
  const database = await checkDatabase();
  if (!database.up) {
    const { up: _up, ...check } = database;
    return { checks: [check], errorsLastDay: 0 };
  }

  const since = new Date(Date.now() - DAY);
  const [
    settings,
    migrations,
    lastEmail,
    lastEmailFail,
    lastWebhook,
    lastWebhookOk,
    connection,
    errorsLastDay,
  ] = await Promise.all([
    getSettings(),
    checkMigrations(),
    lastEvent("email.send"),
    lastEvent("email.send", "ERROR"),
    lastEvent("stripe.webhook"),
    lastEvent("stripe.webhook", "INFO"),
    db.mcpConnection.findFirst({
      where: { lastUsedAt: { not: null } },
      orderBy: { lastUsedAt: "desc" },
      select: { lastUsedAt: true },
    }),
    db.systemEvent.count({ where: { level: "ERROR", createdAt: { gte: since } } }),
  ]);

  const { up: _up, ...databaseCheck } = database;
  const checks: HealthCheck[] = [databaseCheck, migrations];

  // Email. "Configured" is not the same as "working", so the last actual send
  // outranks the settings — a key that stopped working still looks configured.
  if (!emailIsConfigured(settings)) {
    checks.push({
      key: "email",
      label: "Email",
      // Off is a choice, not a fault: a friend's instance with no Resend
      // account was showing a warning dot it could only clear by signing up.
      status: "ok",
      summary: "Off — invites are links you copy; digests need it.",
      detail: "Add a Resend API key and a from address in the Email tab to send invites and digests.",
    });
  } else if (lastEmailFail && (!lastEmail || lastEmailFail.id === lastEmail.id)) {
    checks.push({
      key: "email",
      label: "Email",
      status: "down",
      summary: `The last send failed, ${ago(lastEmailFail.createdAt)}.`,
      detail: lastEmailFail.message,
    });
  } else {
    checks.push({
      key: "email",
      label: "Email",
      status: "ok",
      summary: lastEmail ? `Last send ${ago(lastEmail.createdAt)}.` : "Configured, nothing sent yet.",
      detail: "",
    });
  }

  // Billing. The question worth answering is not "is the key set" but "is
  // Stripe still reaching us" — entitlement only stays correct while webhooks
  // arrive, and a webhook that silently stops produces no error anywhere.
  //
  // "A webhook arrived" is not the same as "a webhook worked", and conflating
  // them is how this check would report green on its own worst case: the wrong
  // signing secret rejects every delivery, so deliveries keep arriving and
  // billing is completely broken. So the last *successful* one is what counts,
  // and a rejection with nothing successful behind it is a down, not a warn.
  if (!billingIsConfigured(settings)) {
    checks.push({
      key: "billing",
      label: "Billing",
      status: "ok",
      summary: "Not configured. Nobody is being charged.",
      detail: "",
    });
  } else if (!lastWebhook) {
    checks.push({
      key: "billing",
      label: "Billing",
      status: "warn",
      summary: "Configured, but Stripe has never called the webhook.",
      detail: "Check the endpoint URL and its events in the Stripe dashboard.",
    });
  } else if (lastWebhook.level === "INFO") {
    const stale = Date.now() - lastWebhook.createdAt.getTime() > 30 * DAY;
    checks.push({
      key: "billing",
      label: "Billing",
      status: stale ? "warn" : "ok",
      summary: `Last delivery ${ago(lastWebhook.createdAt)}.`,
      detail: stale ? "Nothing in a month. Check the endpoint is still enabled." : "",
    });
  } else {
    // The most recent delivery failed. Whether that is a broken instance or a
    // stray probe depends on whether anything has succeeded lately.
    const recentlyWorked =
      lastWebhookOk && Date.now() - lastWebhookOk.createdAt.getTime() < 7 * DAY;
    checks.push({
      key: "billing",
      label: "Billing",
      status: recentlyWorked ? "warn" : "down",
      summary: recentlyWorked
        ? `A delivery failed ${ago(lastWebhook.createdAt)}, but others are getting through.`
        : `No delivery has succeeded. The last one failed ${ago(lastWebhook.createdAt)}.`,
      detail: lastWebhook.message,
    });
  }

  checks.push(await scheduleCheck(settings));

  checks.push({
    key: "assistants",
    label: "Assistants",
    status: "ok",
    summary: connection?.lastUsedAt
      ? `Last tool call ${ago(connection.lastUsedAt)}.`
      : "No assistant has connected yet.",
    detail: "",
  });

  checks.push({
    key: "errors",
    label: "Errors",
    status: errorsLastDay === 0 ? "ok" : errorsLastDay > 20 ? "down" : "warn",
    summary:
      errorsLastDay === 0
        ? "Nothing failed in the last 24 hours."
        : `${errorsLastDay} in the last 24 hours.`,
    detail: "",
  });

  return { checks, errorsLastDay };
}

/**
 * Whether the four scheduled jobs are running, weighed by whether anybody
 * needs them to. A job nobody has switched on is fine off; a job somebody is
 * counting on, with nothing calling it, is the failure this check exists for —
 * a Monday summary that has never been sent produces no error anywhere.
 */
async function scheduleCheck(settings: InstanceSettings): Promise<HealthCheck> {
  const [states, digestPeople, watches, postings, mailPeople, leases, pushPeople, backupPlaces] = await Promise.all([
    scheduleStates(settings),
    db.profile.count({
      where: { OR: [{ weeklyDigest: true }, { dailyNudge: true }, { winsNudge: true }] },
    }),
    db.companyWatch.count({ where: { enabled: true } }),
    // ARCHIVE FILTER: an archived application is not waiting on a posting check.
    db.application.count({ where: { archivedAt: null, closedAt: null, jobUrl: { not: "" } } }),
    db.profile.count({ where: { mailSweep: true } }),
    listLeases(),
    db.pushSubscription.findMany({ distinct: ["userId"], select: { userId: true } }).then((rows) => rows.length),
    db.backupDestination.count({ where: { cadence: { not: "OFF" } } }),
  ]);
  const leaseError = new Map(leases.filter((row) => row.lastError).map((row) => [row.name, row.lastError]));
  const wanted: Record<Job, { count: number; what: string }> = {
    digest: { count: digestPeople, what: `${digestPeople} ${digestPeople === 1 ? "person has" : "people have"} a digest on` },
    boards: { count: watches, what: `${watches} board ${watches === 1 ? "watch is" : "watches are"} on` },
    postings: { count: postings, what: `${postings} open ${postings === 1 ? "application has" : "applications have"} a posting link` },
    mail: { count: mailPeople, what: `${mailPeople} ${mailPeople === 1 ? "person has" : "people have"} the mail sweep on` },
    push: { count: pushPeople, what: `${pushPeople} ${pushPeople === 1 ? "person has" : "people have"} a phone signed up for reminders` },
    backups: { count: backupPlaces, what: `${backupPlaces} scheduled ${backupPlaces === 1 ? "backup is" : "backups are"} set up` },
  };
  const label: Record<Job, string> = {
    digest: "Digest",
    boards: "Boards",
    postings: "Postings",
    mail: "Mail",
    push: "Push",
    backups: "Backups",
  };

  const parts: string[] = [];
  const missing: string[] = [];
  for (const job of Object.keys(states) as Job[]) {
    const state = states[job];
    if (state.running && state.lastRunAt) {
      parts.push(`${label[job]} ran ${ago(state.lastRunAt)}`);
    } else if (wanted[job].count > 0) {
      parts.push(`${label[job]} ${state.enabled ? (state.lastRunAt ? "stopped" : "never called") : "off"}`);
      const address = job === "digest" ? "/api/digest/<token>" : `/api/sweep/<token>?only=${job}`;
      const why = !state.enabled
        ? `in-app jobs are off (background_jobs) and the ${job === "digest" ? "digest" : "sweep"} token is not set`
        : leaseError.has(job)
          ? `its last run failed: ${leaseError.get(job)}`
          : state.lastRunAt
            ? `it last ran ${state.lastRunAt.toISOString().slice(0, 10)}, from the app or ${address}`
            : settings.backgroundJobs
              ? "it has not run yet; in-app jobs start a few minutes after the server does"
              : `nothing has ever called ${address}`;
      missing.push(`${wanted[job].what}, but ${why}.`);
    } else {
      parts.push(`${label[job]} ${state.enabled ? (state.lastRunAt ? "stopped" : "never called") : "off"}, unused`);
    }
  }
  return {
    key: "schedules",
    label: "Schedules",
    status: missing.length === 0 ? "ok" : "warn",
    summary: `${parts.join(". ")}.`,
    detail: missing.length
      ? `${missing.join(" ")} Set the digest and sweep tokens under Admin → Configuration and point your host's scheduler at /api/digest/<token> and /api/sweep/<token>.`
      : "",
  };
}

// ---------------------------------------------------------------------------
// Tool latency
// ---------------------------------------------------------------------------

/** How long latency rows are kept. A week is enough to see a regression land. */
const TIMING_DAYS = 7;

/**
 * Record how long one tool call took. Instance-level and contentless: the
 * tool's name and the milliseconds, never who called it or with what. Never
 * throws — a metrics write must not turn a successful call into a failure.
 */
export async function recordToolTiming(tool: string, ms: number, ok: boolean) {
  try {
    await db.toolTiming.create({ data: { tool, ms: Math.max(0, Math.round(ms)), ok } });
  } catch {
    // Swallowed on purpose; see above.
  }
}

export type ToolLatency = { tool: string; calls: number; p50: number; p95: number; max: number; failed: number };

/**
 * p50 and p95 per tool over the last `hours`, slowest p95 first. Prunes rows
 * past the retention window on the way, which is the only cleanup the table
 * needs: it is read rarely and by an admin.
 */
export async function toolLatency(hours = 24): Promise<ToolLatency[]> {
  await db.toolTiming
    .deleteMany({ where: { createdAt: { lt: new Date(Date.now() - TIMING_DAYS * DAY) } } })
    .catch(() => undefined);
  const since = new Date(Date.now() - Math.min(Math.max(hours, 1), TIMING_DAYS * 24) * 3_600_000);
  const rows = await db.$queryRaw<
    { tool: string; calls: bigint; p50: number; p95: number; max: number; failed: bigint }[]
  >`
    SELECT "tool",
           COUNT(*) AS calls,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY "ms") AS p50,
           percentile_cont(0.95) WITHIN GROUP (ORDER BY "ms") AS p95,
           MAX("ms") AS max,
           COUNT(*) FILTER (WHERE NOT "ok") AS failed
    FROM "ToolTiming"
    WHERE "createdAt" >= ${since}
    GROUP BY "tool"
    ORDER BY p95 DESC
    LIMIT 100`;
  return rows.map((row) => ({
    tool: row.tool,
    calls: Number(row.calls),
    p50: Math.round(Number(row.p50)),
    p95: Math.round(Number(row.p95)),
    max: Number(row.max),
    failed: Number(row.failed),
  }));
}
