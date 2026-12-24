import { NextResponse, type NextRequest } from "next/server";
import { getSettings } from "@/lib/settings";
import { currentUserForApi } from "@/lib/auth";
import { baseUrlFrom, cookiesAreSecure } from "@/lib/request-url";
import { DROPBOX_STATE_COOKIE, dropboxIsConfigured, dropboxStart } from "@/lib/data/backups";

/**
 * Start connecting a Dropbox for backups. Signed-in only: the grant lands on
 * the account in the session cookie and nowhere else, the same rule as the
 * Gmail and Drive connects.
 */
export async function GET(request: NextRequest) {
  const settings = await getSettings();
  const user = await currentUserForApi();
  if (!user) return NextResponse.redirect(new URL("/login?next=/settings?tab=connections", request.url));
  if (!dropboxIsConfigured(settings)) {
    return NextResponse.redirect(new URL("/settings?tab=connections&backup=not_set_up", request.url));
  }
  const baseUrl = settings.publicUrl || baseUrlFrom(request.headers, request.url);
  const { url, cookie } = dropboxStart(settings, baseUrl);
  const response = NextResponse.redirect(url);
  response.cookies.set(DROPBOX_STATE_COOKIE, cookie, {
    httpOnly: true,
    sameSite: "lax",
    secure: cookiesAreSecure(request.headers),
    path: "/",
    maxAge: 600,
  });
  return response;
}
