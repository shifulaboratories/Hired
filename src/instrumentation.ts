/**
 * Runs once when the server starts, after `prisma migrate deploy` has created
 * the tables. Used to provision the owner account on a fresh install so
 * self-hosting needs no configuration at all, and to start the scheduled jobs.
 *
 * The Node-only work is behind a positive `=== "nodejs"` test, the shape Next
 * documents: it inlines NEXT_RUNTIME at compile time and drops the branch from
 * the edge bundle. An early `return` for the other runtime does NOT drop what
 * follows, and the scheduler's import chain reaches imapflow, which the edge
 * bundle cannot resolve ("Can't resolve 'stream'" in dev).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Nothing to provision without a database; `next build` also has none.
    if (!process.env.DATABASE_URL) return;

    const { bootstrap } = await import("@/lib/bootstrap");
    await bootstrap();

    // The digest and the sweeps, on a timer, with a Postgres lease per job so
    // only one replica runs each. Off when the background_jobs Setting is off.
    const { startScheduler } = await import("@/lib/jobs");
    startScheduler();
  }
}

/**
 * Anything a page, server action or route throws that nothing else caught.
 * Next calls this on the server for every such error; it lands in
 * admin_recent_errors as source "app" and on the log as one JSON line.
 *
 * The route's pattern is kept (`/applications/[id]`), never the address: a
 * path carries record ids and a query string can carry anything. A redirect
 * or a notFound() is not an error, and Next does not report those here.
 */
export async function onRequestError(
  error: unknown,
  request: { method: string; path: string },
  context: { routerKind: string; routePath: string; routeType: string },
) {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (!process.env.DATABASE_URL) return;
    const { recordSystemEvent } = await import("@/lib/data/system");
    const message = error instanceof Error ? error.message || error.name : String(error);
    const digest = (error as { digest?: unknown } | null)?.digest;
    await recordSystemEvent({
      source: "app",
      message: `A ${context.routeType} threw: ${message}`,
      detail: `${request.method} ${context.routePath}${typeof digest === "string" ? ` (digest ${digest})` : ""}`,
    });
  }
}
