import { protectedResourceMetadata } from "@/lib/data/oauth";
import { oauthBaseUrl, oauthCors, oauthJson } from "@/lib/oauth-http";

export const dynamic = "force-dynamic";

/**
 * The path-suffixed form, /.well-known/oauth-protected-resource/api/mcp, which a
 * client probes first when a 401 carries no pointer. Same document: there is
 * one protected resource on this instance.
 */
export async function GET(request: Request) {
  return oauthJson(protectedResourceMetadata(await oauthBaseUrl(request)), 200, {
    "Cache-Control": "public, max-age=3600",
  });
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: oauthCors() });
}
