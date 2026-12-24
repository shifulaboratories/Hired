/**
 * Where this instance is reachable, worked out from the request.
 *
 * The Public URL setting is the answer whenever it is set; this is the
 * fallback for an instance that has not been told its own address yet. The
 * forwarded headers matter because every supported deployment — Railway,
 * Docker behind a proxy — terminates TLS in front of the app, so `host` alone
 * reports the internal name and `http` for a site that is actually https.
 *
 * Takes a plain `Headers` so route handlers and server components can both use
 * it. The same two lines are still inlined in about ten older call sites;
 * they predate this file and are worth folding in next time one is touched.
 */
export function baseUrlFrom(headers: Headers, requestUrl?: string) {
  const host = headers.get("x-forwarded-host") ?? headers.get("host") ?? "";
  if (!host) return requestUrl ? new URL(requestUrl).origin : "http://localhost:3000";
  const proto =
    headers.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/**
 * Whether the person reached this page over https, which is what decides
 * whether a cookie may be marked Secure.
 *
 * It used to be NODE_ENV, and that locked people out of their own server: a
 * browser throws away a Secure cookie that arrives over plain http, so signing
 * in at http://192.168.1.20:3000 or http://mac-mini.local:3000 succeeded and
 * then landed back on the sign-in page. Next fills x-forwarded-proto in itself
 * when no proxy has, so a missing header is not a case that reaches here in
 * practice; it counts as https, the safe way to be wrong.
 */
export function cookiesAreSecure(headers: Headers): boolean {
  const proto = headers.get("x-forwarded-proto");
  if (!proto) return process.env.NODE_ENV === "production";
  // A chain of proxies appends; the first is the one the browser spoke to.
  return proto.split(",")[0].trim().toLowerCase() === "https";
}
