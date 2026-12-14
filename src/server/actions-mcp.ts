"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import * as me from "@/lib/data/me";
import * as calendarFeed from "@/lib/data/calendar-feed";
import * as spreadsheet from "@/lib/data/spreadsheet-import";
import type { ColumnMapping, SpreadsheetFormat } from "@/lib/csv-import";
import { getSettings } from "@/lib/settings";
import { requireUser } from "@/lib/auth";

/**
 * Server actions for the conversation work (round 2, MCP stream).
 *
 * A file of its own rather than more of actions.ts, so three streams of work
 * landing at once do not all edit one two-thousand-line file. The same rules
 * hold: the caller comes from their session cookie and nothing here accepts a
 * userId, and every action is a thin door onto a data function that a tool
 * also calls.
 */

/** Beginner mode, the same switch update_profile's beginnerMode sets. */
export async function setBeginnerModeAction(on: boolean) {
  const user = await requireUser();
  const result = await me.setBeginnerMode(user.id, on);
  revalidatePath("/settings");
  return result;
}

/** The instance's public address, else the address this request arrived on. */
async function baseUrlForRequest() {
  const settings = await getSettings();
  if (settings.publicUrl.trim()) return settings.publicUrl.trim();
  const headerList = await headers();
  const host = headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "localhost:3000";
  const proto = headerList.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/** The calendar feed: the same mint and revoke set_capture_link `calendar` does. */
export async function mintCalendarFeedAction() {
  const user = await requireUser();
  const feed = await calendarFeed.mintCalendarFeed(user.id, await baseUrlForRequest());
  revalidatePath("/settings");
  return feed;
}

export async function revokeCalendarFeedAction() {
  const user = await requireUser();
  const done = await calendarFeed.revokeCalendarFeed(user.id);
  revalidatePath("/settings");
  return done;
}

/**
 * A spreadsheet onto the board: the same import import_everything does with
 * `text`. Run it with dryRun first and show the mapping; a mapping dialog
 * sends the corrected columns back as `mapping`.
 */
export async function importSpreadsheetAction(input: {
  text: string;
  format?: SpreadsheetFormat;
  mapping?: ColumnMapping;
  dryRun?: boolean;
}) {
  const user = await requireUser();
  const report = await spreadsheet.importSpreadsheet(user.id, input);
  if (!report.dryRun && report.created.applications > 0) revalidatePath("/applications");
  return report;
}
