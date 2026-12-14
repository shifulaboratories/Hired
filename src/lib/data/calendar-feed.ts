import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { isClaimed } from "@/lib/auth";
import { listSchedule } from "@/lib/data/schedule";
import { buildIcs, type IcsEvent } from "@/lib/ics";

/**
 * The calendar feed: a private ICS address of the dates this app knows about,
 * for the calendar a person already checks every morning.
 *
 * Shaped after the capture link on purpose — one row per person, a "cal_"
 * token resolved through a unique index, rotate or revoke at will — with one
 * difference that matters: this address READS. Whoever holds it sees company
 * names, role titles and when the interviews are. That is the same bargain as
 * an unlisted /p/<slug> share, and it is why the feed carries titles and
 * dates and never a note, a posting or a person's email, and why it is off
 * until somebody asks for it.
 *
 * Never contains meetings from a connected Google or Microsoft calendar: those
 * are already in that calendar, and echoing them back would double every one.
 */

/** Once a minute is enough resolution for "last fetched". */
const LAST_USED_RESOLUTION_MS = 60_000;
/** How far back and ahead the feed reaches. Calendars keep what they saw. */
const BACK_DAYS = 30;
const AHEAD_DAYS = 180;

export type CalendarFeedView = {
  exists: boolean;
  /** The https address, for a person to paste into "subscribe by URL". */
  url: string;
  /** The same address as webcal://, which opens the calendar app directly. */
  webcal: string;
  lastUsedAt: Date | null;
  createdAt: Date | null;
  note: string;
};

function view(row: { token: string; lastUsedAt: Date | null; createdAt: Date } | null, baseUrl: string): CalendarFeedView {
  if (!row) return { exists: false, url: "", webcal: "", lastUsedAt: null, createdAt: null, note: "" };
  const base = baseUrl.trim().replace(/\/+$/, "");
  const url = base ? `${base}/api/calendar/${row.token}` : "";
  return {
    exists: true,
    url,
    webcal: url.replace(/^https?:\/\//, "webcal://"),
    lastUsedAt: row.lastUsedAt,
    createdAt: row.createdAt,
    note: url
      ? ""
      : "This instance has no public URL set, so there is no address to build the feed from. An admin sets it under Admin → Configuration.",
  };
}

export async function getCalendarFeed(userId: string, baseUrl: string): Promise<CalendarFeedView> {
  return view(await db.calendarFeed.findUnique({ where: { userId } }), baseUrl);
}

/** Mints one, or replaces the token on the row that exists. The old URL dies at once. */
export async function mintCalendarFeed(userId: string, baseUrl: string): Promise<CalendarFeedView> {
  const token = `cal_${randomBytes(24).toString("hex")}`;
  const row = await db.calendarFeed.upsert({
    where: { userId },
    create: { userId, token },
    update: { token, lastUsedAt: null },
  });
  return view(row, baseUrl);
}

export async function revokeCalendarFeed(userId: string): Promise<{ revoked: boolean }> {
  const { count } = await db.calendarFeed.deleteMany({ where: { userId } });
  return { revoked: count > 0 };
}

/**
 * The owner of a feed token, or null for an unknown token or a suspended or
 * unclaimed account. Stamps lastUsedAt at most once a minute, never awaited.
 */
export async function userByCalendarToken(token: string | null | undefined) {
  if (!token || !token.startsWith("cal_")) return null;
  const feed = await db.calendarFeed.findUnique({ where: { token }, include: { user: true } });
  if (!feed || !feed.user.isActive || !isClaimed(feed.user)) return null;
  const now = Date.now();
  if (!feed.lastUsedAt || now - feed.lastUsedAt.getTime() > LAST_USED_RESOLUTION_MS) {
    void db.calendarFeed.update({ where: { id: feed.id }, data: { lastUsedAt: new Date(now) } }).catch(() => {});
  }
  return feed.user;
}

/**
 * The feed itself. Takes the owning userId first like every content read —
 * the route resolves it from the token and passes it in.
 */
export async function calendarFeedIcs(userId: string, now = new Date()): Promise<string> {
  const from = new Date(now.getTime() - BACK_DAYS * 86_400_000);
  const to = new Date(now.getTime() + AHEAD_DAYS * 86_400_000);
  const entries = await listSchedule(userId, from, to, { meetings: false });
  const events: IcsEvent[] = [];
  for (const entry of entries) {
    if (entry.kind === "INTERVIEW") {
      events.push({
        uid: `interview-${entry.id}@hired`,
        start: entry.date,
        allDay: false,
        durationMinutes: 60,
        summary: entry.title,
        description: entry.detail,
      });
    } else if (entry.kind === "OFFER") {
      events.push({
        uid: `offer-${entry.id}@hired`,
        start: entry.date,
        allDay: true,
        summary: `Offer deadline: ${entry.company ?? entry.title}`,
        description: entry.detail,
      });
    } else if (entry.kind === "FOLLOW_UP") {
      events.push({
        uid: `follow-${entry.contactId ? "c" : "a"}-${entry.id}@hired`,
        start: entry.date,
        allDay: true,
        summary: `Chase: ${entry.title}`,
        description: entry.detail,
      });
    } else if (entry.kind === "TASK" && !entry.done) {
      events.push({
        uid: `task-${entry.id}@hired`,
        start: entry.date,
        allDay: true,
        summary: entry.title,
        description: entry.detail,
      });
    }
  }
  return buildIcs("Job search", events, now);
}
