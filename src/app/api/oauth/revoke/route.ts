import { revokeToken } from "@/lib/data/oauth";
import { clientCredentials, oauthCors, oauthErrorResponse, readForm } from "@/lib/oauth-http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** RFC 7009 token revocation. 200 whether or not the token existed. */
export async function POST(request: Request) {
  try {
    const form = await readForm(request);
    const { clientId, secret } = clientCredentials(request, form);
    await revokeToken({ clientId, secret, token: form.token ?? "" });
    return new Response(null, { status: 200, headers: { "Cache-Control": "no-store", ...oauthCors() } });
  } catch (error) {
    return oauthErrorResponse(error);
  }
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: oauthCors() });
}
