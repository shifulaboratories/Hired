"use server";

/**
 * Server actions for the platform round: notifications on this device,
 * webhooks and backups. A file of its own so parallel work never edits the
 * same lines of actions.ts. Same rules: every action resolves the caller from
 * the session cookie, never accepts a userId, and calls the data function an
 * MCP tool already reaches — set_push_notifications, create_webhook and its
 * siblings, set_backup and run_backup.
 *
 * Subscribing a device is the one thing here no tool can do, because only the
 * browser on that device can produce a subscription.
 */

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import type { BackupCadence, BackupProvider } from "@prisma/client";
import { requireUser } from "@/lib/auth";
import * as push from "@/lib/data/push";
import * as webhooks from "@/lib/data/webhooks";
import * as backups from "@/lib/data/backups";
import * as semantic from "@/lib/data/semantic";
import * as me from "@/lib/data/me";

type Result<T = undefined> = { ok: true; value: T } | { ok: false; error: string };

async function attempt<T>(run: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "That did not work." };
  }
}

export async function pushPublicKeyAction() {
  await requireUser();
  return (await push.pushKeys()).publicKey;
}

export async function subscribePushAction(subscription: { endpoint: string; keys: { p256dh: string; auth: string } }) {
  const user = await requireUser();
  const agent = (await headers()).get("user-agent") ?? "";
  return attempt(async () => {
    const row = await push.subscribePush(user.id, subscription, agent);
    revalidatePath("/settings");
    return row;
  });
}

export async function unsubscribePushAction(idOrEndpoint: string) {
  const user = await requireUser();
  return attempt(async () => {
    const result = await push.unsubscribePush(user.id, idOrEndpoint);
    revalidatePath("/settings");
    return result;
  });
}

export async function setPushPreferencesAction(patch: Partial<push.PushPreferences>) {
  const user = await requireUser();
  return attempt(() => push.setPushPreferences(user.id, patch));
}

export async function testPushAction() {
  const user = await requireUser();
  return attempt(() => push.testPush(user.id));
}

export async function createWebhookAction(input: { url: string; events: string[]; description: string }) {
  const user = await requireUser();
  return attempt(async () => {
    const row = await webhooks.createWebhook(user.id, input);
    revalidatePath("/settings");
    return { id: row.id, secret: row.secret };
  });
}

export async function updateWebhookAction(id: string, patch: { active?: boolean; events?: string[] }) {
  const user = await requireUser();
  return attempt(async () => {
    await webhooks.updateWebhook(user.id, id, patch);
    revalidatePath("/settings");
    return undefined;
  });
}

export async function deleteWebhookAction(id: string) {
  const user = await requireUser();
  return attempt(async () => {
    await webhooks.deleteWebhook(user.id, id);
    revalidatePath("/settings");
    return undefined;
  });
}

export async function testWebhookAction(id: string) {
  const user = await requireUser();
  return attempt(async () => {
    const result = await webhooks.testWebhook(user.id, id);
    revalidatePath("/settings");
    return result;
  });
}

export async function setBackupScheduleAction(provider: BackupProvider, patch: { cadence?: BackupCadence; keep?: number }) {
  const user = await requireUser();
  return attempt(async () => {
    await backups.setBackupSchedule(user.id, provider, patch);
    revalidatePath("/settings");
    return undefined;
  });
}

export async function runBackupAction(provider: BackupProvider) {
  const user = await requireUser();
  return attempt(async () => {
    const [result] = await backups.runBackup(user.id, provider);
    revalidatePath("/settings");
    if (!result.ok) throw new Error(result.error);
    return result;
  });
}

export async function disconnectBackupAction(provider: BackupProvider) {
  const user = await requireUser();
  return attempt(async () => {
    await backups.disconnectBackup(user.id, provider);
    revalidatePath("/settings");
    return undefined;
  });
}

// --- Search by meaning -------------------------------------------------------
// No tool sets these: the key is a credential, and a conversation is the wrong
// place for one to travel (the same call as AssistantKey). search_me uses it.

export async function setSemanticSearchAction(input: { baseUrl: string; apiKey: string; model: string }) {
  const user = await requireUser();
  return attempt(async () => {
    const view = await semantic.setSemanticSearch(user.id, input);
    revalidatePath("/settings");
    return view;
  });
}

export async function reindexSemanticSearchAction() {
  const user = await requireUser();
  return attempt(async () => {
    const result = await semantic.reindexSemanticSearch(user.id);
    revalidatePath("/settings");
    return result.view;
  });
}

export async function clearSemanticSearchAction() {
  const user = await requireUser();
  return attempt(async () => {
    const view = await semantic.clearSemanticSearch(user.id);
    revalidatePath("/settings");
    return view;
  });
}

// --- Language ------------------------------------------------------------------

export async function setLanguageAction(language: string) {
  const user = await requireUser();
  return attempt(async () => {
    const saved = await me.setLanguage(user.id, language);
    revalidatePath("/", "layout");
    return saved;
  });
}
