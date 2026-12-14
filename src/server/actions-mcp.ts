"use server";

import { revalidatePath } from "next/cache";
import * as me from "@/lib/data/me";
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
