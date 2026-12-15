import { OAuthError, exchangeCode, refreshTokens } from "@/lib/data/oauth";
import { clientCredentials, oauthBaseUrl, oauthCors, oauthErrorResponse, oauthJson, readForm } from "@/lib/oauth-http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** The token endpoint: authorization_code (with PKCE) and refresh_token. */
export async function POST(request: Request) {
  try {
    const form = await readForm(request);
    const { clientId, secret } = clientCredentials(request, form);
    if (form.grant_type === "authorization_code") {
      return oauthJson(
        await exchangeCode({
          clientId,
          secret,
          code: form.code ?? "",
          redirectUri: form.redirect_uri ?? "",
          codeVerifier: form.code_verifier ?? "",
          resource: form.resource ?? "",
          baseUrl: await oauthBaseUrl(request),
        }),
      );
    }
    if (form.grant_type === "refresh_token") {
      return oauthJson(await refreshTokens({ clientId, secret, refreshToken: form.refresh_token ?? "" }));
    }
    throw new OAuthError("unsupported_grant_type", "grant_type must be authorization_code or refresh_token.");
  } catch (error) {
    return oauthErrorResponse(error);
  }
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: oauthCors() });
}
