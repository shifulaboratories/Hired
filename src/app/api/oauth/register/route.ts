import { registerClient } from "@/lib/data/oauth";
import { oauthCors, oauthErrorResponse, oauthJson } from "@/lib/oauth-http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * RFC 7591 dynamic client registration. Open, as the MCP spec expects: a
 * registration grants nothing by itself, since every sign-in still needs the
 * person's own password and their yes on the consent screen. Registrations
 * nobody signs in with are swept after a day.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") {
      return oauthJson({ error: "invalid_client_metadata", error_description: "Send the client metadata as JSON." }, 400);
    }
    return oauthJson(await registerClient(body), 201);
  } catch (error) {
    return oauthErrorResponse(error);
  }
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: oauthCors() });
}
