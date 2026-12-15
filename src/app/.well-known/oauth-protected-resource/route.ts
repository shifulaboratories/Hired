import { protectedResourceMetadata } from "@/lib/data/oauth";
import { oauthBaseUrl, oauthCors, oauthJson } from "@/lib/oauth-http";

export const dynamic = "force-dynamic";

/** RFC 9728: where an MCP client learns which authorization server signs people in here. */
export async function GET(request: Request) {
  return oauthJson(protectedResourceMetadata(await oauthBaseUrl(request)), 200, {
    "Cache-Control": "public, max-age=3600",
  });
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: oauthCors() });
}
