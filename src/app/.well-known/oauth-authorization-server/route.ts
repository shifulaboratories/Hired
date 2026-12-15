import { authorizationServerMetadata } from "@/lib/data/oauth";
import { oauthBaseUrl, oauthCors, oauthJson } from "@/lib/oauth-http";

export const dynamic = "force-dynamic";

/** RFC 8414 authorization server metadata. */
export async function GET(request: Request) {
  return oauthJson(authorizationServerMetadata(await oauthBaseUrl(request)), 200, {
    "Cache-Control": "public, max-age=3600",
  });
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: oauthCors() });
}
