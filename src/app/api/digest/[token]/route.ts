import { timingSafeEqual } from "node:crypto";
import { runDigestSweep } from "@/lib/data/digest";
import { claimJob, recordJobRun, releaseJob } from "@/lib/data/scheduled";
import { HOLDER } from "@/lib/jobs";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * The scheduler's entry point.
 *
 * This app runs no timers and no background workers — the transport is
 * stateless on purpose, and a replica that quietly became the one sending
 * everybody's mail would be the end of that. So the schedule lives outside:
 * a self-hoster points their platform's cron at this address, hourly, and the
 * sweep decides who is actually due.
 *
 * The token is a Setting rather than an environment variable, because
 * DATABASE_URL being the only variable is a promise the README makes. An
 * unset token means the address is off entirely — not "open", off — which is
 * the right default for a URL that makes an instance send mail.
 *
 * Compared in constant time. It is a short secret in a path that lands in
 * every access log, and the one attack it has to survive is somebody timing
 * responses to guess it a character at a time.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const settings = await getSettings();

  if (!settings.digestToken) {
    return json({ error: "Digests are not scheduled on this instance." }, 404);
  }
  // A wrong token records NOTHING, deliberately. Logging it would hand anyone
  // who can reach this address a way to write a row per request into the event
  // log — a few thousand of them bury whatever an admin was actually looking at
  // in admin_recent_errors, and there is no rate limit in front of an
  // unauthenticated route. A 404 is the whole answer.
  if (!matches(token, settings.digestToken)) {
    return json({ error: "Not found" }, 404);
  }

  // The in-app scheduler's lease (src/lib/jobs.ts): never two digest runs at
  // once, which is the one overlap that could send somebody the same mail twice.
  if (!(await claimJob("digest", 0, HOLDER))) {
    return json({ skipped: "Already running." }, 200);
  }
  try {
    const report = await runDigestSweep();
    // After the run, so a sweep that throws leaves the clock where it was and the
    // health check goes on saying the digest has not run.
    await recordJobRun("digest");
    await releaseJob("digest", HOLDER);
    return json(report, 200);
  } catch (error) {
    await releaseJob("digest", HOLDER, error instanceof Error ? error.message : "The digest failed.");
    throw error;
  }
}

/** POST as well: some schedulers only speak POST, and this is idempotent. */
export const POST = GET;

function matches(given: string, expected: string) {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  // timingSafeEqual throws on a length mismatch, which would leak the length.
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}
