import type { BackupCadence, BackupProvider } from "@prisma/client";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { getSettings, googleIsConfigured, type InstanceSettings } from "@/lib/settings";
import { refreshAccessToken as refreshGoogle, revokeToken as revokeGoogle } from "@/lib/accounts/google";
import { exportWorkspace } from "@/lib/data/transfer";
import { timeZoneOf } from "@/lib/data/me";
import { civilDay } from "@/lib/time";

/**
 * Backups to somewhere the person owns: their Google Drive or their Dropbox.
 *
 * The file is exactly what export_everything hands back — the whole workspace
 * as one reimportable JSON document — so a backup and a manual export can
 * never disagree about what "everything" means, and import_everything restores
 * either. What that file leaves out (credentials, attachments' bytes) and why
 * is COVERAGE in transfer.ts.
 *
 * The grants are as narrow as each provider offers. Drive is drive.file: this
 * app can see the files it made and nothing else in the drive. Dropbox is an
 * App folder app: everything lives under Apps/<app name>/ and nothing outside
 * it is reachable. Pruning ("keep the last eight") only ever deletes files
 * named like ours inside that folder.
 *
 * Per-person functions take userId first. `sweepBackups` is instance-level —
 * it decides who is due — and is called by the scheduler, like the sweeps in
 * watch.ts.
 */

const FILE_PREFIX = "hired-backup-";
const DRIVE_FOLDER_NAME = "Hired backups";
const TIMEOUT_MS = 60_000;

export const BACKUP_PROVIDERS: BackupProvider[] = ["GOOGLE_DRIVE", "DROPBOX"];
export const BACKUP_CADENCES: BackupCadence[] = ["DAILY", "WEEKLY", "OFF"];

export const PROVIDER_LABEL: Record<BackupProvider, string> = {
  GOOGLE_DRIVE: "Google Drive",
  DROPBOX: "Dropbox",
};

export function dropboxIsConfigured(settings: InstanceSettings) {
  return Boolean(settings.dropboxAppKey && settings.dropboxAppSecret);
}

/** Which providers this instance can offer at all, given what the admin set up. */
export function availableProviders(settings: InstanceSettings): BackupProvider[] {
  return BACKUP_PROVIDERS.filter((provider) =>
    provider === "GOOGLE_DRIVE" ? googleIsConfigured(settings) : dropboxIsConfigured(settings),
  );
}

/** Where a person starts connecting one, in a browser. */
export function connectPath(provider: BackupProvider) {
  return provider === "GOOGLE_DRIVE" ? "/api/auth/google?backup=1" : "/api/backups/dropbox";
}

// ---------------------------------------------------------------------------
// Reads and settings
// ---------------------------------------------------------------------------

export type BackupStatus = {
  provider: BackupProvider;
  label: string;
  connected: boolean;
  /** Offered on this instance: the admin set up the provider. */
  available: boolean;
  accountEmail: string;
  cadence: BackupCadence;
  keep: number;
  lastBackupAt: Date | null;
  lastBackupName: string;
  lastBackupBytes: number;
  lastError: string;
  /** A path on this instance that starts connecting it, for a browser. */
  connectPath: string;
};

export async function listBackups(userId: string): Promise<BackupStatus[]> {
  const [rows, settings] = await Promise.all([
    db.backupDestination.findMany({ where: { userId } }),
    getSettings(),
  ]);
  const offered = availableProviders(settings);
  return BACKUP_PROVIDERS.map((provider) => {
    const row = rows.find((candidate) => candidate.provider === provider);
    return {
      provider,
      label: PROVIDER_LABEL[provider],
      connected: Boolean(row),
      available: offered.includes(provider),
      accountEmail: row?.accountEmail ?? "",
      cadence: row?.cadence ?? "WEEKLY",
      keep: row?.keep ?? 8,
      lastBackupAt: row?.lastBackupAt ?? null,
      lastBackupName: row?.lastBackupName ?? "",
      lastBackupBytes: row?.lastBackupBytes ?? 0,
      lastError: row?.lastError ?? "",
      connectPath: connectPath(provider),
    };
  });
}

/** Called by the OAuth callbacks. Reconnecting replaces the tokens and keeps the schedule. */
export async function connectBackupDestination(
  userId: string,
  input: {
    provider: BackupProvider;
    accountEmail: string;
    refreshToken: string;
    accessToken: string;
    expiresAt: Date | null;
  },
) {
  const tokens = {
    accountEmail: input.accountEmail,
    refreshToken: input.refreshToken,
    accessToken: input.accessToken,
    accessTokenExpiresAt: input.expiresAt,
    lastError: "",
    lastErrorAt: null,
  };
  return db.backupDestination.upsert({
    where: { userId_provider: { userId, provider: input.provider } },
    create: { userId, provider: input.provider, ...tokens },
    update: tokens,
    select: { id: true, provider: true },
  });
}

export async function setBackupSchedule(
  userId: string,
  provider: BackupProvider,
  patch: { cadence?: BackupCadence; keep?: number },
) {
  const row = await db.backupDestination.findUnique({ where: { userId_provider: { userId, provider } } });
  if (!row) {
    throw new Error(
      `${PROVIDER_LABEL[provider]} is not connected. Connecting it needs a browser: open ${connectPath(provider)} on this instance while signed in.`,
    );
  }
  const keep = patch.keep === undefined ? undefined : Math.trunc(patch.keep);
  if (keep !== undefined && !(keep >= 1 && keep <= 100)) throw new Error("keep is between 1 and 100 files.");
  await db.backupDestination.update({
    where: { id: row.id },
    data: { ...(patch.cadence ? { cadence: patch.cadence } : {}), ...(keep !== undefined ? { keep } : {}) },
  });
  return (await listBackups(userId)).find((status) => status.provider === provider)!;
}

/** Forget a destination and revoke the grant. The files already there stay — they are the person's. */
export async function disconnectBackup(userId: string, provider: BackupProvider) {
  const row = await db.backupDestination.findUnique({ where: { userId_provider: { userId, provider } } });
  if (!row) return { disconnected: false };
  if (provider === "GOOGLE_DRIVE") await revokeGoogle(row.refreshToken || row.accessToken);
  else await dropboxRevoke(row.accessToken);
  await db.backupDestination.delete({ where: { id: row.id } });
  return { disconnected: true };
}

// ---------------------------------------------------------------------------
// Running one
// ---------------------------------------------------------------------------

type Row = NonNullable<Awaited<ReturnType<typeof db.backupDestination.findUnique>>>;

async function freshToken(row: Row, settings: InstanceSettings): Promise<string> {
  if (row.accessToken && row.accessTokenExpiresAt && row.accessTokenExpiresAt.getTime() > Date.now() + 60_000) {
    return row.accessToken;
  }
  const refreshed =
    row.provider === "GOOGLE_DRIVE"
      ? await refreshGoogle(settings, row.refreshToken)
      : await dropboxRefresh(settings, row.refreshToken);
  await db.backupDestination.update({
    where: { id: row.id },
    data: { accessToken: refreshed.accessToken, accessTokenExpiresAt: refreshed.expiresAt },
  });
  return refreshed.accessToken;
}

export type BackupResult = { provider: BackupProvider; ok: boolean; name: string; bytes: number; error: string };

/** One backup to one destination, now. Records the outcome on the row either way. */
async function runOne(userId: string, row: Row, settings: InstanceSettings): Promise<BackupResult> {
  const zone = await timeZoneOf(userId);
  const stamp = new Date().toISOString().slice(11, 16).replace(":", "");
  const name = `${FILE_PREFIX}${civilDay(new Date(), zone)}-${stamp}.json`;
  try {
    const body = JSON.stringify(await exportWorkspace(userId), null, 2);
    const token = await freshToken(row, settings);
    if (row.provider === "GOOGLE_DRIVE") {
      const folderId = await driveFolder(token, row);
      await driveUpload(token, folderId, name, body);
      await drivePrune(token, folderId, row.keep);
    } else {
      await dropboxUpload(token, name, body);
      await dropboxPrune(token, row.keep);
    }
    const bytes = Buffer.byteLength(body);
    await db.backupDestination.update({
      where: { id: row.id },
      data: { lastBackupAt: new Date(), lastBackupName: name, lastBackupBytes: bytes, lastError: "", lastErrorAt: null },
    });
    return { provider: row.provider, ok: true, name, bytes, error: "" };
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 300) : "The backup failed.";
    await db.backupDestination.update({
      where: { id: row.id },
      data: { lastError: message, lastErrorAt: new Date() },
    });
    return { provider: row.provider, ok: false, name, bytes: 0, error: message };
  }
}

/** Back up now, to one provider or to every connected one. */
export async function runBackup(userId: string, provider?: BackupProvider): Promise<BackupResult[]> {
  const rows = await db.backupDestination.findMany({
    where: { userId, ...(provider ? { provider } : {}) },
  });
  if (rows.length === 0) {
    throw new Error(
      provider
        ? `${PROVIDER_LABEL[provider]} is not connected. Connect it from Settings → Connections in a browser.`
        : "No backup destination is connected. Connect Google Drive or Dropbox from Settings → Connections in a browser.",
    );
  }
  const settings = await getSettings();
  const results: BackupResult[] = [];
  for (const row of rows) results.push(await runOne(userId, row, settings));
  return results;
}

const CADENCE_MS: Record<BackupCadence, number> = { DAILY: 86_400_000, WEEKLY: 7 * 86_400_000, OFF: Infinity };

/**
 * Instance-level: everybody whose backup is due, backed up. Due means the
 * cadence has passed since the last success, less an hour so an hourly
 * scheduler that drifts does not skip a day.
 */
export async function sweepBackups(now = new Date()) {
  const rows = await db.backupDestination.findMany({ where: { cadence: { not: "OFF" } } });
  const settings = await getSettings();
  let ran = 0;
  let failed = 0;
  for (const row of rows) {
    const last = row.lastBackupAt?.getTime() ?? 0;
    // A failure is retried after six hours rather than on every run, so a
    // revoked grant does not hammer the provider hourly.
    const lastFailure = row.lastErrorAt?.getTime() ?? 0;
    if (now.getTime() - last < CADENCE_MS[row.cadence] - 3_600_000) continue;
    if (lastFailure > last && now.getTime() - lastFailure < 6 * 3_600_000) continue;
    const result = await runOne(row.userId, row, settings);
    ran += 1;
    if (!result.ok) failed += 1;
  }
  return { destinations: rows.length, ran, failed };
}

// ---------------------------------------------------------------------------
// Google Drive, over plain HTTP
// ---------------------------------------------------------------------------

const DRIVE = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD = "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id";

async function driveJson<T>(token: string, url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`Google Drive answered ${response.status}${text ? `: ${text.slice(0, 160)}` : ""}`);
  }
  return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
}

/** The folder this app made, made again if somebody deleted it. */
async function driveFolder(token: string, row: Row): Promise<string> {
  if (row.folderId) {
    const found = await driveJson<{ id: string; trashed: boolean }>(
      token,
      `${DRIVE}/files/${encodeURIComponent(row.folderId)}?fields=id,trashed`,
    ).catch(() => null);
    if (found && !found.trashed) return found.id;
  }
  const created = await driveJson<{ id: string }>(token, `${DRIVE}/files?fields=id`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: DRIVE_FOLDER_NAME, mimeType: "application/vnd.google-apps.folder" }),
  });
  await db.backupDestination.update({ where: { id: row.id }, data: { folderId: created.id } });
  return created.id;
}

async function driveUpload(token: string, folderId: string, name: string, body: string) {
  const boundary = `hired${randomBytes(8).toString("hex")}`;
  const multipart = [
    `--${boundary}`,
    "Content-Type: application/json; charset=UTF-8",
    "",
    JSON.stringify({ name, parents: [folderId], mimeType: "application/json" }),
    `--${boundary}`,
    "Content-Type: application/json",
    "",
    body,
    `--${boundary}--`,
    "",
  ].join("\r\n");
  await driveJson(token, DRIVE_UPLOAD, {
    method: "POST",
    headers: { "content-type": `multipart/related; boundary=${boundary}` },
    body: multipart,
  });
}

async function drivePrune(token: string, folderId: string, keep: number) {
  const q = `'${folderId}' in parents and trashed = false and name contains '${FILE_PREFIX}'`;
  const listed = await driveJson<{ files: { id: string; name: string }[] }>(
    token,
    `${DRIVE}/files?q=${encodeURIComponent(q)}&orderBy=createdTime desc&fields=files(id,name)&pageSize=200`,
  );
  for (const file of listed.files.filter((entry) => entry.name.startsWith(FILE_PREFIX)).slice(keep)) {
    await driveJson(token, `${DRIVE}/files/${encodeURIComponent(file.id)}`, { method: "DELETE" }).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Dropbox, over plain HTTP
// ---------------------------------------------------------------------------

const DROPBOX_AUTHORIZE = "https://www.dropbox.com/oauth2/authorize";
const DROPBOX_TOKEN = "https://api.dropboxapi.com/oauth2/token";
const DROPBOX_API = "https://api.dropboxapi.com/2";
const DROPBOX_CONTENT = "https://content.dropboxapi.com/2";
export const DROPBOX_STATE_COOKIE = "hired_dropbox_oauth";

export function dropboxRedirectUri(baseUrl: string) {
  return `${baseUrl.replace(/\/$/, "")}/api/backups/dropbox/callback`;
}

/** A signed state cookie, same idea as Google's: nothing half-finished is stored. */
export function dropboxStart(settings: InstanceSettings, baseUrl: string) {
  const state = randomBytes(16).toString("hex");
  const mac = createHmac("sha256", settings.dropboxAppSecret).update(state).digest("base64url");
  const params = new URLSearchParams({
    client_id: settings.dropboxAppKey,
    response_type: "code",
    token_access_type: "offline",
    redirect_uri: dropboxRedirectUri(baseUrl),
    state,
  });
  return { url: `${DROPBOX_AUTHORIZE}?${params.toString()}`, cookie: `${state}.${mac}` };
}

export function dropboxStateMatches(settings: InstanceSettings, cookie: string | undefined, returned: string | null) {
  if (!cookie || !returned) return false;
  const [state, mac] = cookie.split(".");
  if (!state || !mac || state !== returned) return false;
  const expected = Buffer.from(createHmac("sha256", settings.dropboxAppSecret).update(state).digest("base64url"));
  const actual = Buffer.from(mac);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

async function dropboxTokenRequest(params: Record<string, string>) {
  const response = await fetch(DROPBOX_TOKEN, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok || typeof body.access_token !== "string") {
    throw new Error(`Dropbox refused: ${String(body.error_description ?? body.error ?? response.status)}`);
  }
  const seconds = typeof body.expires_in === "number" ? body.expires_in : 14_400;
  return {
    accessToken: body.access_token,
    refreshToken: typeof body.refresh_token === "string" ? body.refresh_token : "",
    expiresAt: new Date(Date.now() + seconds * 1000),
  };
}

export async function dropboxExchange(settings: InstanceSettings, code: string, baseUrl: string) {
  const grant = await dropboxTokenRequest({
    code,
    grant_type: "authorization_code",
    client_id: settings.dropboxAppKey,
    client_secret: settings.dropboxAppSecret,
    redirect_uri: dropboxRedirectUri(baseUrl),
  });
  const account = await dropboxCall<{ email?: string }>(grant.accessToken, "/users/get_current_account", null).catch(
    () => ({}) as { email?: string },
  );
  return { ...grant, email: account.email ?? "" };
}

async function dropboxRefresh(settings: InstanceSettings, refreshToken: string) {
  const grant = await dropboxTokenRequest({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: settings.dropboxAppKey,
    client_secret: settings.dropboxAppSecret,
  });
  return { accessToken: grant.accessToken, expiresAt: grant.expiresAt };
}

async function dropboxCall<T>(token: string, path: string, args: unknown): Promise<T> {
  const response = await fetch(`${DROPBOX_API}${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      ...(args === null ? {} : { "content-type": "application/json" }),
    },
    body: args === null ? undefined : JSON.stringify(args),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`Dropbox answered ${response.status}${text ? `: ${text.slice(0, 160)}` : ""}`);
  }
  return (await response.json().catch(() => ({}))) as T;
}

async function dropboxUpload(token: string, name: string, body: string) {
  const response = await fetch(`${DROPBOX_CONTENT}/files/upload`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/octet-stream",
      "Dropbox-API-Arg": JSON.stringify({ path: `/${name}`, mode: "overwrite", mute: true }),
    },
    body,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`Dropbox answered ${response.status}${text ? `: ${text.slice(0, 160)}` : ""}`);
  }
}

async function dropboxPrune(token: string, keep: number) {
  const listed = await dropboxCall<{ entries: { ".tag": string; name: string; path_lower: string }[] }>(
    token,
    "/files/list_folder",
    { path: "" },
  );
  const ours = listed.entries
    .filter((entry) => entry[".tag"] === "file" && entry.name.startsWith(FILE_PREFIX))
    // The names sort by date because the date leads them.
    .sort((a, b) => b.name.localeCompare(a.name));
  for (const entry of ours.slice(keep)) {
    await dropboxCall(token, "/files/delete_v2", { path: entry.path_lower }).catch(() => {});
  }
}

async function dropboxRevoke(token: string) {
  if (!token) return;
  await fetch(`${DROPBOX_API}/auth/token/revoke`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(() => {});
}
