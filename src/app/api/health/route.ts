import { db } from "@/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Is this process up and can it reach its database. For a host's health check
 * (railway.json points here) and for an uptime monitor, so it needs no sign-in
 * and says nothing an outsider could use: no version, no counts, no names.
 * admin_health is the full answer, for admins.
 *
 * 200 with `{ "status": "ok" }`, or 503 with `{ "status": "down" }` when the
 * database does not answer within five seconds.
 */
export async function GET() {
  const started = Date.now();
  const reachable = await Promise.race([
    db.$queryRaw`SELECT 1`.then(() => true).catch(() => false),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 5_000).unref?.()),
  ]);
  return new Response(JSON.stringify({ status: reachable ? "ok" : "down", ms: Date.now() - started }), {
    status: reachable ? 200 : 503,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}
