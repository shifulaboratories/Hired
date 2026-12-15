import { currentUserForApi } from "@/lib/auth";
import {
  approveAuthorization,
  checkAuthorizeRequest,
  issuerFor,
  redirectWith,
  type AuthorizeParams,
} from "@/lib/data/oauth";
import { oauthBaseUrl } from "@/lib/oauth-http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const FIELDS = [
  "response_type",
  "client_id",
  "redirect_uri",
  "state",
  "scope",
  "code_challenge",
  "code_challenge_method",
  "resource",
] as const;

function seeOther(location: string) {
  return new Response(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store" } });
}

function page(message: string, status = 400) {
  return new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

/**
 * The consent screen's Allow and Cancel. A form POST from our own page only:
 * a cross-site POST is refused before anything else is looked at, because a
 * page elsewhere submitting this form on a signed-in person's behalf is the
 * whole attack a consent screen exists to stop.
 */
export async function POST(request: Request) {
  const baseUrl = await oauthBaseUrl(request);
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  const requestOrigin = new URL(request.url).origin;
  const sameOrigin = origin ? origin === new URL(baseUrl).origin || origin === requestOrigin : site === "same-origin";
  if (!sameOrigin || (site && site !== "same-origin")) return page("This form can only be sent from Hired itself.", 403);

  const user = await currentUserForApi();
  if (!user) return page("Your session ended. Go back to the app you were connecting and start again.", 401);

  const form = await request.formData();
  const params: AuthorizeParams = {};
  for (const field of FIELDS) {
    const value = form.get(field);
    if (typeof value === "string") params[field] = value;
  }

  const checked = await checkAuthorizeRequest(params, baseUrl);
  const issuer = issuerFor(baseUrl);
  if (!checked.ok) {
    if (checked.redirectable && checked.redirectUri) {
      return seeOther(
        redirectWith(checked.redirectUri, {
          error: checked.error,
          error_description: checked.message,
          state: checked.state ?? "",
          iss: issuer,
        }),
      );
    }
    return page(checked.message);
  }

  const { request: authorize } = checked;
  if (form.get("decision") !== "allow") {
    return seeOther(
      redirectWith(authorize.redirectUri, {
        error: "access_denied",
        error_description: "The person declined to connect.",
        state: authorize.state,
        iss: issuer,
      }),
    );
  }

  try {
    return seeOther(await approveAuthorization(user.id, authorize, issuer));
  } catch (error) {
    return page(error instanceof Error ? error.message : "Could not connect that app.", 409);
  }
}
