import { corsHeaders, handleMcpPost, mcpUnauthorized } from "@/lib/mcp/handler";
import { userByBearer } from "@/lib/auth";
import { oauthBaseUrl } from "@/lib/oauth-http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Header-authenticated variant, for clients that send `Authorization: Bearer`.
 * Takes either a connection token (rsm_…) or an OAuth access token (hat_…), and
 * is the single URL a client that signs people in with OAuth connects to.
 */
function bearer(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() ?? null;
}

async function unauthorized(request: Request) {
  return mcpUnauthorized(`${await oauthBaseUrl(request)}/.well-known/oauth-protected-resource`);
}

export async function POST(request: Request) {
  const caller = await userByBearer(bearer(request), request.headers.get("user-agent") ?? "");
  if (!caller) return unauthorized(request);
  return handleMcpPost(request, caller);
}

export async function GET(request: Request) {
  const caller = await userByBearer(bearer(request));
  if (!caller) return unauthorized(request);
  return new Response(null, { status: 405, headers: { Allow: "POST", ...corsHeaders() } });
}

export async function DELETE() {
  return new Response(null, { status: 204, headers: corsHeaders() });
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: corsHeaders() });
}
