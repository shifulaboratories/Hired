"use server";

/**
 * Server actions for the quality-of-life round: the paste box on Today, the
 * board's one-click next steps, the duplicate check and the new-contact paste.
 *
 * A file of its own so three threads building in parallel never edit the same
 * lines of src/server/actions.ts. Same rules as that file: every action
 * resolves the caller from the session cookie and never accepts a userId, and
 * every one of them calls a function in src/lib/data that an MCP tool already
 * reaches — capture_job_posting, append_role_background, create_contact,
 * move_application_stage, tag_records — so nothing here is a UI-only power.
 */

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import * as pipeline from "@/lib/data/pipeline";
import * as me from "@/lib/data/me";
import { readinessByApplication } from "@/lib/data/readiness";
import { bragText } from "@/lib/paste-kind";

function revalidateSearch(id?: string) {
  revalidatePath("/");
  revalidatePath("/applications");
  if (id) revalidatePath(`/applications/${id}`);
}

/** A pasted link, straight onto the wishlist. Same path as capture_job_posting. */
export async function capturePastedLinkAction(url: string) {
  const user = await requireUser();
  try {
    const result = await pipeline.captureJobPosting(user.id, url);
    if (result.captured) {
      revalidateSearch(result.application.id);
      return {
        ok: true as const,
        id: result.application.id,
        company: result.application.company.name,
        roleTitle: result.application.roleTitle,
      };
    }
    return {
      ok: false as const,
      reason: result.reason,
      duplicateId: result.duplicate?.existingId ?? null,
    };
  } catch (error) {
    return { ok: false as const, reason: error instanceof Error ? error.message : "Could not read that page.", duplicateId: null };
  }
}

/** The role a win should land on: the current one, newest first. */
export async function currentRoleAction() {
  const user = await requireUser();
  const roles = await me.listRoles(user.id);
  const current = roles.find((role) => role.isCurrent) ?? roles[0] ?? null;
  return current ? { id: current.id, title: current.title, company: current.company, isCurrent: current.isCurrent } : null;
}

/** A win, appended to a role's background. Same write as append_role_background. */
export async function appendWinAction(roleId: string, text: string) {
  const user = await requireUser();
  const body = bragText(text);
  if (!body) throw new Error("Nothing to save.");
  const month = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(new Date());
  await me.appendToRoleBackground(user.id, roleId, `- ${body}`, month, undefined, { headingIfNew: true });
  revalidatePath("/me");
  revalidatePath(`/me/roles/${roleId}`);
}

/**
 * Whether this employer and role are already live on the board, matched the
 * way createApplicationIfNew matches. Read-only, for the new-application
 * dialog's warning.
 */
export async function findDuplicateApplicationAction(company: string, roleTitle: string) {
  const user = await requireUser();
  if (!company.trim() || !roleTitle.trim()) return null;
  const rows = await pipeline.listApplicationNames(user.id);
  const wanted = pipeline.applicationKey(company, roleTitle);
  const hit = rows.find((row) => pipeline.applicationKey(row.company.name, row.roleTitle) === wanted);
  return hit ? { id: hit.id, company: hit.company.name, roleTitle: hit.roleTitle, stage: hit.stage } : null;
}

/**
 * Close applications as ghosted, in bulk: moved to Lost with the Ghosted loss
 * reason. The reason resolves by name in the one tag catalogue, the same way
 * move_application_stage's loss_reasons does, so there is never a second
 * "Ghosted" beside the seeded one. Returns where each one was, for the undo.
 */
export async function closeAsGhostedAction(ids: string[]) {
  const user = await requireUser();
  if (ids.length === 0) return { moved: [] as string[], before: [] };
  const rows = await pipeline.listApplicationNames(user.id);
  const before = rows.filter((row) => ids.includes(row.id)).map((row) => ({ id: row.id, stage: row.stage }));
  const result = await pipeline.moveApplicationsStage(user.id, ids, "LOST", { lossReasons: ["Ghosted"] }, "Closed as ghosted");
  revalidateSearch();
  return { moved: result.moved, before: before.filter((row) => result.moved.includes(row.id)) };
}

/** Put applications back where they were, for the undo on a bulk close. */
export async function restoreStagesAction(moves: { id: string; stage: Parameters<typeof pipeline.moveApplicationStage>[2] }[]) {
  const user = await requireUser();
  for (const move of moves) {
    await pipeline.moveApplicationStage(user.id, move.id, move.stage);
  }
  revalidateSearch();
}

/** Readiness dots for a set of cards, read after the board paints. */
export async function readinessAction(ids: string[]) {
  const user = await requireUser();
  return Object.fromEntries(await readinessByApplication(user.id, ids));
}

/** A contact from a paste, with the fields the dialog confirmed. */
export async function createContactFromPasteAction(input: {
  name: string;
  title?: string;
  company?: string;
  email?: string;
  phone?: string;
  linkedin?: string;
  website?: string;
}) {
  const user = await requireUser();
  if (!input.name.trim()) throw new Error("A contact needs a name.");
  const contact = await pipeline.createContact(user.id, {
    name: input.name.trim(),
    title: input.title?.trim(),
    email: input.email?.trim(),
    phone: input.phone?.trim(),
    linkedin: input.linkedin?.trim(),
    website: input.website?.trim(),
    companies: input.company?.trim() ? [input.company.trim()] : [],
  });
  revalidatePath("/crm/contacts");
  return contact.id;
}
