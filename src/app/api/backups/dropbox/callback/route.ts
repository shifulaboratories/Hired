import { NextResponse, type NextRequest } from "next/server";
import { getSettings } from "@/lib/settings";
import { currentUserForApi } from "@/lib/auth";
import { baseUrlFrom } from "@/lib/request-url";
import { recordSystemEvent } from "@/lib/data/system";
import {
  DROPBOX_STATE_COOKIE,
  connectBackupDestination,
  dropboxExchange,
  dropboxIsConfigured,
  dropboxStateMatches,
} from "@/lib/data/backups";

/**
 * Where Dropbox sends the browser back. Every exit clears the state cookie so
 * one code can never be replayed, and only a fixed word travels back in the
 * URL — Dropbox's own error text goes to the event log.
 */
export async function GET(request: NextRequest) {
  const settings = await getSettings();
  const finish = (outcome: string) => {
    const target = new URL("/settings?tab=connections", request.url);
    target.searchParams.set("backup", outcome);
    const response = NextResponse.redirect(target);
    response.cookies.delete(DROPBOX_STATE_COOKIE);
    return response;
  };

  if (!dropboxIsConfigured(settings)) return finish("not_set_up");
  const user = await currentUserForApi();
  if (!user) return finish("expired_state");
  const url = request.nextUrl;
  if (!dropboxStateMatches(settings, request.cookies.get(DROPBOX_STATE_COOKIE)?.value, url.searchParams.get("state"))) {
    return finish("expired_state");
  }
  if (url.searchParams.get("error")) return finish("cancelled");
  const code = url.searchParams.get("code");
  if (!code) return finish("failed");

  try {
    const baseUrl = settings.publicUrl || baseUrlFrom(request.headers, request.url);
    const grant = await dropboxExchange(settings, code, baseUrl);
    if (!grant.refreshToken) return finish("no_refresh_token");
    await connectBackupDestination(user.id, {
      provider: "DROPBOX",
      accountEmail: grant.email,
      refreshToken: grant.refreshToken,
      accessToken: grant.accessToken,
      expiresAt: grant.expiresAt,
    });
    return finish("connected");
  } catch (error) {
    await recordSystemEvent({
      level: "ERROR",
      source: "backup",
      message: "Connecting Dropbox for backups failed",
      detail: error instanceof Error ? error.message : "Unknown error",
      userEmail: user.email,
    });
    return finish("failed");
  }
}
