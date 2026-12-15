import { getSettings } from "@/lib/settings";
import { baseUrlFrom } from "@/lib/request-url";
import { OAuthError } from "@/lib/data/oauth";

/**
 * The HTTP edges of the OAuth server (src/lib/data/oauth.ts): where this
 * instance is, how a client authenticates at the token endpoint, and the
 * JSON shapes RFC 6749 wants errors in. Route handlers stay three lines each.
 */

/** The Public URL setting when it is set, so the issuer is stable behind any proxy. */
export async function oauthBaseUrl(request: Request) {
  const { publicUrl } = await getSettings();
  return (publicUrl.trim() || baseUrlFrom(request.headers, request.url)).replace(/\/+$/, "");
}

/** Discovery and the token endpoint are called from browsers too (MCP Inspector, web clients). */
export function oauthCors(): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, MCP-Protocol-Version",
    "Access-Control-Max-Age": "86400",
  };
}

export function oauthJson(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      Pragma: "no-cache",
      ...oauthCors(),
      ...extra,
    },
  });
}

export function oauthErrorResponse(error: unknown) {
  if (error instanceof OAuthError) {
    const extra: Record<string, string> =
      error.status === 401 ? { "WWW-Authenticate": 'Basic realm="hired"' } : {};
    return oauthJson({ error: error.code, error_description: error.message }, error.status, extra);
  }
  console.error("oauth", error);
  return oauthJson({ error: "server_error", error_description: "Something went wrong on this side." }, 500);
}

/**
 * The token and revocation endpoints take form-encoded bodies (RFC 6749
 * §4.1.3), which is what every client sends. JSON is accepted as well because
 * a few hand-rolled clients send it and refusing costs them a connection.
 */
export async function readForm(request: Request): Promise<Record<string, string>> {
  const type = request.headers.get("content-type") ?? "";
  const out: Record<string, string> = {};
  if (type.includes("application/json")) {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    for (const [key, value] of Object.entries(body ?? {})) if (typeof value === "string") out[key] = value;
    return out;
  }
  const text = await request.text();
  for (const [key, value] of new URLSearchParams(text)) out[key] = value;
  return out;
}

/** client_secret_basic, or the id and secret from the body (client_secret_post / none). */
export function clientCredentials(request: Request, form: Record<string, string>) {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Basic\s+(.+)$/i.exec(header.trim());
  if (match) {
    try {
      const decoded = Buffer.from(match[1], "base64").toString("utf8");
      const colon = decoded.indexOf(":");
      if (colon > 0) {
        return {
          clientId: decodeURIComponent(decoded.slice(0, colon)),
          secret: decodeURIComponent(decoded.slice(colon + 1)) || null,
        };
      }
    } catch {
      // fall through to the body
    }
  }
  return { clientId: form.client_id ?? "", secret: form.client_secret || null };
}
