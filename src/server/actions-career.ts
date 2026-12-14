"use server";

/**
 * Server actions for career mode, network paths, the mail reading queue and
 * the person's own assistant key.
 *
 * A file of its own so the threads building in parallel never edit the same
 * lines of src/server/actions.ts. Same rules as that file: every action
 * resolves the caller from the session cookie and never accepts a userId, and
 * each calls a function in src/lib/data that a tool already reaches —
 * career_mode, who_do_i_know, import_linkedin_archive, get_email_thread —
 * with one stated exception: the assistant key, which is a credential and has
 * no tool on purpose (see the decision log, 2026-12-14).
 */

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import * as career from "@/lib/data/career";
import * as network from "@/lib/data/network";
import * as mailSweep from "@/lib/data/mail-sweep";
import * as assistant from "@/lib/data/assistant";
import type { LinkedInConnection } from "@/lib/linkedin-archive";

function message(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

/** The 90-day plan onto the current role. Same call as career_mode start_plan. */
export async function startNinetyDayPlanAction() {
  const user = await requireUser();
  try {
    const result = await career.startNinetyDayPlan(user.id);
    revalidatePath("/");
    revalidatePath("/tasks");
    revalidatePath(`/me/${result.roleId}`);
    return { ok: true as const, created: result.created.length };
  } catch (error) {
    return { ok: false as const, reason: message(error, "Could not start the plan.") };
  }
}

/** A LinkedIn connection made into a contact at the company it matched. */
export async function contactFromConnectionAction(connectionId: string, companyId: string) {
  const user = await requireUser();
  try {
    const result = await network.contactFromConnection(user.id, connectionId, companyId);
    revalidatePath(`/crm/companies/${companyId}`);
    revalidatePath("/crm/contacts");
    return { ok: true as const, ...result };
  } catch (error) {
    return { ok: false as const, reason: message(error, "Could not add them.") };
  }
}

/**
 * Connections.csv, read in the browser, stored as the network index. The same
 * write import_linkedin_archive makes with connections true, minus filing
 * contacts — the paste here is only for "who do I know there".
 */
export async function importConnectionsAction(rows: LinkedInConnection[]) {
  const user = await requireUser();
  if (!Array.isArray(rows) || rows.length === 0) {
    return { ok: false as const, reason: "No connections came through. Is it Connections.csv?" };
  }
  try {
    const clean = rows
      .filter((row) => row && typeof row.name === "string")
      .map((row) => ({
        name: String(row.name ?? ""),
        title: String(row.title ?? ""),
        company: String(row.company ?? ""),
        email: String(row.email ?? ""),
        linkedin: String(row.linkedin ?? ""),
        connectedAt: String(row.connectedAt ?? ""),
      }));
    const result = await network.replaceConnections(user.id, clean);
    revalidatePath("/");
    revalidatePath("/crm/companies");
    return { ok: true as const, ...result };
  } catch (error) {
    return { ok: false as const, reason: message(error, "Could not read that file.") };
  }
}

/** "That one is nothing": off the reading queue without opening it. */
export async function markMailReadAction(threadIds: string[]) {
  const user = await requireUser();
  const result = await mailSweep.markMailRead(user.id, threadIds.slice(0, 100));
  revalidatePath("/");
  return result;
}

export async function setAssistantKeyAction(apiKey: string, model: string) {
  const user = await requireUser();
  try {
    const view = await assistant.setAssistantKey(user.id, { apiKey, model });
    revalidatePath("/", "layout");
    return { ok: true as const, view };
  } catch (error) {
    return { ok: false as const, reason: message(error, "Could not save that key.") };
  }
}

export async function clearAssistantKeyAction() {
  const user = await requireUser();
  const view = await assistant.clearAssistantKey(user.id);
  revalidatePath("/", "layout");
  return { ok: true as const, view };
}
