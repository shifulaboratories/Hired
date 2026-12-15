import webpush from "web-push";
import { db } from "@/lib/db";
import { getSettings, SETTING_KEYS } from "@/lib/settings";
import { nudgeContent } from "@/lib/data/digest";
import { timeZoneOf } from "@/lib/data/me";
import { civilDay, clockIn } from "@/lib/time";
import { listFeed } from "@/lib/data/feed";
import { INBOX_FEED_MIN_SCORE } from "@/lib/data/inbox";
import { planAllows } from "@/lib/data/plan";

/**
 * Web push: the morning "N things today", a heads-up before an interview and
 * word of a strong new job match, on a phone or a desktop browser, without email.
 *
 * Per-person functions take userId first. The two instance-level ones —
 * `pushKeys` and `sweepPushReminders` — follow scheduled.ts and system.ts: they
 * are the instance talking about itself, and say so.
 *
 * Keys: VAPID needs one key pair per instance. Asking a self-hoster to
 * generate one would be a step nobody takes, so the first device that
 * subscribes mints it and it is stored as two Settings rows, visible on the
 * Variables screen like everything else configurable. No env var — invariant 5.
 *
 * What gets pushed is deliberately the same as the email nudge (nudgeContent),
 * so the two channels never disagree about what is due. A push says the count
 * and the first two names, and opens Today.
 */

export type PushPayload = {
  title: string;
  body: string;
  /** Where tapping it opens. A path on this instance. */
  url?: string;
  /** Same tag replaces an earlier notification rather than stacking. */
  tag?: string;
};

/** Instance-level: the key pair, minted on first use. */
export async function pushKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const settings = await getSettings();
  if (settings.vapidPublicKey && settings.vapidPrivateKey) {
    return { publicKey: settings.vapidPublicKey, privateKey: settings.vapidPrivateKey };
  }
  const fresh = webpush.generateVAPIDKeys();
  // createMany with skipDuplicates, not upsert: two first subscribers at once
  // must agree on ONE pair, so the loser's pair is discarded and both re-read.
  await db.setting.createMany({
    data: [
      { key: SETTING_KEYS.vapidPublicKey, value: fresh.publicKey },
      { key: SETTING_KEYS.vapidPrivateKey, value: fresh.privateKey },
    ],
    skipDuplicates: true,
  });
  const rows = await db.setting.findMany({
    where: { key: { in: [SETTING_KEYS.vapidPublicKey, SETTING_KEYS.vapidPrivateKey] } },
  });
  const value = (key: string) => rows.find((row) => row.key === key)?.value ?? "";
  return { publicKey: value(SETTING_KEYS.vapidPublicKey), privateKey: value(SETTING_KEYS.vapidPrivateKey) };
}

/** A readable name for a device, from its user agent. */
export function deviceLabel(userAgent: string): string {
  const ua = userAgent || "";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Firefox\//.test(ua)
      ? "Firefox"
      : /Chrome\//.test(ua)
        ? "Chrome"
        : /Safari\//.test(ua)
          ? "Safari"
          : "Browser";
  const os = /iPhone|iPad/.test(ua)
    ? "iOS"
    : /Android/.test(ua)
      ? "Android"
      : /Mac OS X/.test(ua)
        ? "macOS"
        : /Windows/.test(ua)
          ? "Windows"
          : /Linux/.test(ua)
            ? "Linux"
            : "";
  return os ? `${browser} on ${os}` : browser;
}

export async function subscribePush(
  userId: string,
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  userAgent = "",
) {
  let endpoint: URL;
  try {
    endpoint = new URL(subscription.endpoint);
  } catch {
    throw new Error("That is not a push subscription.");
  }
  if (endpoint.protocol !== "https:") throw new Error("A push endpoint is always https.");
  if (!subscription.keys?.p256dh || !subscription.keys?.auth) throw new Error("That subscription has no keys.");
  const data = {
    userId,
    p256dh: subscription.keys.p256dh,
    auth: subscription.keys.auth,
    label: deviceLabel(userAgent),
  };
  // Keyed on the endpoint: the same browser subscribing again — or a shared
  // machine where somebody else signed in — moves the device, never duplicates it.
  return db.pushSubscription.upsert({
    where: { endpoint: endpoint.toString() },
    create: { endpoint: endpoint.toString(), ...data },
    update: data,
    select: { id: true, label: true, createdAt: true },
  });
}

/** Forget one device, by its id or its endpoint. */
export async function unsubscribePush(userId: string, idOrEndpoint: string) {
  const { count } = await db.pushSubscription.deleteMany({
    where: { userId, OR: [{ id: idOrEndpoint }, { endpoint: idOrEndpoint }] },
  });
  return { removed: count };
}

export async function listPushDevices(userId: string) {
  return db.pushSubscription.findMany({
    where: { userId },
    select: { id: true, label: true, createdAt: true, lastSentAt: true },
    orderBy: { createdAt: "asc" },
  });
}

export type PushPreferences = {
  dailySummary: boolean;
  summaryHour: number;
  interviewReminders: boolean;
  jobMatches: boolean;
};

const DEFAULTS: PushPreferences = { dailySummary: true, summaryHour: 8, interviewReminders: true, jobMatches: true };

export async function getPushPreferences(userId: string): Promise<PushPreferences> {
  const row = await db.pushPreference.findUnique({ where: { userId } });
  if (!row) return { ...DEFAULTS };
  return {
    dailySummary: row.dailySummary,
    summaryHour: row.summaryHour,
    interviewReminders: row.interviewReminders,
    jobMatches: row.jobMatches,
  };
}

export async function setPushPreferences(userId: string, patch: Partial<PushPreferences>) {
  const clean: Partial<PushPreferences> = {};
  if (patch.dailySummary !== undefined) clean.dailySummary = patch.dailySummary;
  if (patch.interviewReminders !== undefined) clean.interviewReminders = patch.interviewReminders;
  if (patch.jobMatches !== undefined) clean.jobMatches = patch.jobMatches;
  if (patch.summaryHour !== undefined) {
    const hour = Math.trunc(patch.summaryHour);
    if (!(hour >= 0 && hour <= 23)) throw new Error("summaryHour is an hour of the day, 0 to 23.");
    clean.summaryHour = hour;
  }
  await db.pushPreference.upsert({
    where: { userId },
    create: { userId, ...clean },
    update: clean,
  });
  return getPushPreferences(userId);
}

/**
 * Send to every device this person has. A device the push service says is
 * gone (404, 410) is deleted — that is how an uninstalled browser leaves the
 * list. Returns how many devices took it.
 */
export async function sendPush(userId: string, payload: PushPayload): Promise<{ sent: number; removed: number; devices: number }> {
  const devices = await db.pushSubscription.findMany({ where: { userId } });
  if (devices.length === 0) return { sent: 0, removed: 0, devices: 0 };
  const [keys, settings] = await Promise.all([pushKeys(), getSettings()]);
  const subject = settings.publicUrl.startsWith("https://") ? settings.publicUrl : "mailto:push@hired.tools";
  const body = JSON.stringify({ ...payload, title: payload.title.slice(0, 120), body: payload.body.slice(0, 300) });
  let sent = 0;
  let removed = 0;
  for (const device of devices) {
    try {
      await webpush.sendNotification(
        { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
        body,
        { vapidDetails: { subject, publicKey: keys.publicKey, privateKey: keys.privateKey }, TTL: 60 * 60 * 6 },
      );
      sent += 1;
      await db.pushSubscription.update({ where: { id: device.id }, data: { lastSentAt: new Date() } });
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410 || status === 403) {
        // 403 is a key mismatch — the instance's keys were replaced since this
        // device subscribed, and it will never accept one of ours again.
        await db.pushSubscription.delete({ where: { id: device.id } }).catch(() => {});
        removed += 1;
      }
    }
  }
  return { sent, removed, devices: devices.length };
}

export async function testPush(userId: string) {
  const result = await sendPush(userId, {
    title: "Notifications are on",
    body: "This is what a reminder from Hired looks like on this device.",
    url: "/",
    tag: "test",
  });
  if (result.devices === 0) {
    throw new Error(
      "No device has turned notifications on yet. Open Settings → Notifications in a browser on the phone or computer you want them on.",
    );
  }
  return result;
}

/** Marks a key as pushed. False when it already was, so the caller says it once. */
async function claim(userId: string, key: string): Promise<boolean> {
  const { count } = await db.pushLog.createMany({ data: [{ userId, key }], skipDuplicates: true });
  return count === 1;
}

/**
 * Instance-level: everybody who is due a push, pushed. Safe to run hourly, or
 * twice in an hour — the summary is once per civil day per person, each
 * interview reminder is once per round, and each job match is told once, all
 * claimed before sending.
 *
 * Matches: only the inbox's bar (INBOX_FEED_MIN_SCORE), only roles found in
 * the last two days, and one push per sweep however many there are — a phone
 * that buzzes for every posting gets its notifications turned off. A match
 * claimed and then pruned from PushLog after a week is older than the window,
 * so it is never told twice.
 */
export async function sweepPushReminders(now = new Date()) {
  const people = await db.pushSubscription.findMany({ distinct: ["userId"], select: { userId: true } });
  let summaries = 0;
  let reminders = 0;
  let matches = 0;
  for (const { userId } of people) {
    try {
      // With plan limits on, a free account's devices stay subscribed and quiet.
      if (!(await planAllows(userId, "push"))) continue;
      const prefs = await getPushPreferences(userId);
      if (prefs.interviewReminders) {
        const soon = await db.interview.findMany({
          where: {
            userId,
            application: { archivedAt: null },
            outcome: { notIn: ["CANCELLED"] },
            scheduledAt: { gte: now, lte: new Date(now.getTime() + 75 * 60_000) },
          },
          include: { application: { include: { company: { select: { name: true } } } } },
        });
        for (const round of soon) {
          if (!(await claim(userId, `interview:${round.id}:${round.scheduledAt?.toISOString()}`))) continue;
          const minutes = Math.max(0, Math.round(((round.scheduledAt?.getTime() ?? 0) - now.getTime()) / 60_000));
          await sendPush(userId, {
            title: `${round.application.company.name} in ${minutes} minutes`,
            body: `${round.label || `Round ${round.round}`} for ${round.application.roleTitle}. Your prep is on the application.`,
            url: `/applications/${round.applicationId}`,
            tag: `interview-${round.id}`,
          });
          reminders += 1;
        }
      }
      if (prefs.jobMatches) {
        const found = await listFeed(userId, { status: "NEW", days: 2, limit: 10, minScore: INBOX_FEED_MIN_SCORE });
        const fresh = [];
        for (const item of found.items) {
          if (await claim(userId, `feed:${item.id}`)) fresh.push(item);
        }
        if (fresh.length > 0) {
          const names = fresh.slice(0, 3).map((item) => `${item.title} at ${item.company}`);
          await sendPush(userId, {
            title: fresh.length === 1 ? "A strong match in your jobs feed" : `${fresh.length} strong matches in your jobs feed`,
            body: names.join(" · ") + (fresh.length > 3 ? ` and ${fresh.length - 3} more` : ""),
            url: "/#inbox",
            tag: "feed",
          });
          matches += fresh.length;
        }
      }
      if (prefs.dailySummary) {
        const zone = await timeZoneOf(userId);
        if (clockIn(now, zone).hour >= prefs.summaryHour) {
          const today = civilDay(now, zone);
          const row = await db.pushPreference.findUnique({ where: { userId }, select: { lastSummaryOn: true } });
          if (row?.lastSummaryOn !== today) {
            const content = await nudgeContent(userId);
            // Stamped whether or not anything was due, so a day with nothing
            // stays silent instead of being re-checked every hour.
            await db.pushPreference.upsert({
              where: { userId },
              create: { userId, lastSummaryOn: today },
              update: { lastSummaryOn: today },
            });
            if (!content.empty) {
              const names = content.sections.flatMap((section) => section.lines).slice(0, 2);
              await sendPush(userId, { title: content.subject, body: names.join(" · "), url: "/", tag: "daily" });
              summaries += 1;
            }
          }
        }
      }
    } catch {
      // One person's broken device or data is not a reason to skip everybody else.
    }
  }
  await db.pushLog.deleteMany({ where: { sentAt: { lt: new Date(now.getTime() - 7 * 86_400_000) } } });
  return { people: people.length, summaries, reminders, matches };
}
