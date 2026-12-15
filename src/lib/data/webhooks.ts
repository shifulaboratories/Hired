import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { assertPublicTarget } from "@/lib/safe-fetch";
import { recordSystemEvent } from "@/lib/data/system";

/**
 * Webhooks: this person's pipeline, told to a server of theirs as it changes.
 *
 * Every function takes the owning userId first, like the rest of this
 * directory. `emitEvent` is called from the data layer itself — next to the
 * write it describes — rather than from the tool dispatcher or the server
 * actions, so a card dragged on the board and a stage moved by an assistant
 * announce themselves the same way. That is invariant 2 applied to a side
 * effect.
 *
 * Delivery is fire-and-forget and never fails the write that caused it. There
 * is no queue: the transport is stateless and the app runs no workers, so a
 * delivery that fails is recorded on the hook (status, error, a failure count)
 * and not retried. Ten failures in a row and the hook switches itself off,
 * which the list shows, rather than knocking on a dead door forever.
 *
 * Signed with the hook's own secret: X-Hired-Signature is
 * `sha256=` + hex(HMAC-SHA256(secret, timestamp + "." + body)), and the
 * timestamp travels in X-Hired-Timestamp so a receiver can refuse a replay.
 * Only https, only public addresses — the same guard every outbound fetch on a
 * member's behalf goes through — and redirects are not followed.
 */

export const WEBHOOK_EVENTS = [
  "application.created",
  "application.stage_changed",
  "application.archived",
  "company.created",
  "contact.created",
  "task.completed",
  "interview.scheduled",
  "offer.recorded",
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

const MAX_PER_USER = 10;
const DISABLE_AFTER_FAILURES = 10;
const DELIVERY_TIMEOUT_MS = 10_000;

export type WebhookRow = {
  id: string;
  url: string;
  events: string[];
  description: string;
  active: boolean;
  failures: number;
  lastDeliveryAt: Date | null;
  lastStatus: number | null;
  lastError: string;
  createdAt: Date;
};

const PUBLIC_FIELDS = {
  id: true,
  url: true,
  events: true,
  description: true,
  active: true,
  failures: true,
  lastDeliveryAt: true,
  lastStatus: true,
  lastError: true,
  createdAt: true,
} as const;

/** The list, without secrets. A secret is shown once, by createWebhook. */
export async function listWebhooks(userId: string): Promise<WebhookRow[]> {
  return db.webhook.findMany({ where: { userId }, select: PUBLIC_FIELDS, orderBy: { createdAt: "asc" } });
}

function cleanEvents(events: string[] | undefined): string[] {
  if (!events || events.length === 0) return [];
  const unknown = events.filter((event) => !(WEBHOOK_EVENTS as readonly string[]).includes(event));
  if (unknown.length > 0) {
    throw new Error(`Unknown event ${unknown.join(", ")}. The events are: ${WEBHOOK_EVENTS.join(", ")}.`);
  }
  return [...new Set(events)];
}

export async function createWebhook(
  userId: string,
  input: { url: string; events?: string[]; description?: string },
): Promise<WebhookRow & { secret: string }> {
  const count = await db.webhook.count({ where: { userId } });
  if (count >= MAX_PER_USER) throw new Error(`You already have ${MAX_PER_USER} webhooks. Delete one first.`);
  const url = (await assertPublicTarget(input.url, { httpsOnly: true })).toString();
  const secret = `whsec_${randomBytes(24).toString("base64url")}`;
  const row = await db.webhook.create({
    data: {
      userId,
      url,
      secret,
      events: cleanEvents(input.events),
      description: (input.description ?? "").trim().slice(0, 120),
    },
    select: { ...PUBLIC_FIELDS, secret: true },
  });
  return row;
}

/**
 * Change which events a hook gets, or switch it back on. Turning one on clears
 * its failure count, because that is what a person means by "try again".
 */
export async function updateWebhook(
  userId: string,
  id: string,
  patch: { events?: string[]; active?: boolean; description?: string },
): Promise<WebhookRow> {
  const existing = await db.webhook.findFirst({ where: { id, userId }, select: { id: true } });
  if (!existing) throw new Error("No webhook with that id.");
  return db.webhook.update({
    where: { id },
    data: {
      ...(patch.events !== undefined ? { events: cleanEvents(patch.events) } : {}),
      ...(patch.description !== undefined ? { description: patch.description.trim().slice(0, 120) } : {}),
      ...(patch.active !== undefined ? { active: patch.active, ...(patch.active ? { failures: 0 } : {}) } : {}),
    },
    select: PUBLIC_FIELDS,
  });
}

export async function deleteWebhook(userId: string, id: string) {
  const { count } = await db.webhook.deleteMany({ where: { id, userId } });
  if (count === 0) throw new Error("No webhook with that id.");
}

export function signPayload(secret: string, timestamp: string, body: string) {
  return `sha256=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;
}

type Delivery = { ok: boolean; status: number | null; error: string };

async function deliver(
  hook: { id: string; url: string; secret: string },
  type: string,
  data: unknown,
): Promise<Delivery> {
  const id = `evt_${randomUUID().replace(/-/g, "")}`;
  const timestamp = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify({ id, type, createdAt: new Date().toISOString(), data });
  let outcome: Delivery;
  try {
    // Re-checked on every delivery, not just on create: a name that resolved to
    // a public address last month can point inside a network today.
    const url = await assertPublicTarget(hook.url, { httpsOnly: true });
    const response = await fetch(url, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "User-Agent": "Hired-Webhooks/1",
        "X-Hired-Event": type,
        "X-Hired-Delivery": id,
        "X-Hired-Timestamp": timestamp,
        "X-Hired-Signature": signPayload(hook.secret, timestamp, body),
      },
      body,
    });
    const ok = response.status >= 200 && response.status < 300;
    outcome = { ok, status: response.status, error: ok ? "" : `Answered ${response.status}.` };
  } catch (error) {
    outcome = { ok: false, status: null, error: error instanceof Error ? error.message.slice(0, 200) : "Failed." };
  }

  const current = await db.webhook.findUnique({ where: { id: hook.id }, select: { failures: true, active: true } });
  if (current) {
    const failures = outcome.ok ? 0 : current.failures + 1;
    if (current.active && failures === DISABLE_AFTER_FAILURES) {
      // The person sees it on their list; this is so an admin asking "why did
      // my webhooks stop" can find it. The id and the last error, never the URL.
      await recordSystemEvent({
        level: "WARN",
        source: "webhook",
        // The status, not the error text: a failed lookup names the host.
        message: `A webhook switched itself off after ${DISABLE_AFTER_FAILURES} failed deliveries in a row (${
          outcome.status ? `last answer ${outcome.status}` : "the address could not be reached"
        }).`,
        detail: hook.id,
      });
    }
    await db.webhook.update({
      where: { id: hook.id },
      data: {
        lastDeliveryAt: new Date(),
        lastStatus: outcome.status,
        lastError: outcome.error,
        failures,
        ...(failures >= DISABLE_AFTER_FAILURES ? { active: false } : {}),
      },
    });
  }
  return outcome;
}

/**
 * Tell this person's hooks that something happened. Never awaited by the
 * write that called it and never throws: a webhook is a courtesy to a third
 * system, and a slow receiver must not make dragging a card slow.
 */
export function emitEvent(userId: string, type: WebhookEvent, data: Record<string, unknown>): void {
  void (async () => {
    const hooks = await db.webhook.findMany({
      where: { userId, active: true },
      select: { id: true, url: true, secret: true, events: true },
    });
    const wanted = hooks.filter((hook) => hook.events.length === 0 || hook.events.includes(type));
    await Promise.all(wanted.map((hook) => deliver(hook, type, data)));
  })().catch((error) =>
    // Still never thrown at the write that caused it; recorded, so a broken
    // emitter is not silent.
    recordSystemEvent({
      source: "webhook",
      message: `Webhook events could not be sent: ${error instanceof Error ? error.message : String(error)}`,
      detail: type,
    }),
  );
}

/** Send one `ping` event now and say what came back. Awaited, unlike emitEvent. */
export async function testWebhook(userId: string, id: string): Promise<Delivery> {
  const hook = await db.webhook.findFirst({ where: { id, userId }, select: { id: true, url: true, secret: true } });
  if (!hook) throw new Error("No webhook with that id.");
  return deliver(hook, "ping", { message: "A test delivery from Hired. Nothing changed." });
}

/** The shape every application event carries. Ids and names, no notes. */
export function applicationEventData(application: {
  id: string;
  roleTitle: string;
  stage: string;
  jobUrl?: string;
  company?: { id?: string; name: string } | null;
  companyId?: string;
}) {
  return {
    applicationId: application.id,
    roleTitle: application.roleTitle,
    stage: application.stage,
    company: application.company?.name ?? null,
    companyId: application.company?.id ?? application.companyId ?? null,
    jobUrl: application.jobUrl ?? "",
  };
}
