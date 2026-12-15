/**
 * Names for the things a workflow argument points at, and the way back from a
 * name to the record.
 *
 * MCP's completion/complete hands a client bare strings to offer while somebody
 * types a prompt argument, and every workflow argument worth completing here is
 * an id. A list of cuids is no help to anybody, which is why completions were
 * skipped in December 2026. So completion offers a readable label instead
 * ("Acme · Staff Engineer"), and prompts/get turns the label back into the id
 * before the workflow is built — the client never has to know the difference.
 *
 * Labels are not unique in principle (two applications for the same title at
 * the same company), so the resolver only answers when exactly one record
 * carries the label. Anything else is passed through untouched, and the
 * workflow text tells the assistant to look it up, which it can.
 */
import { db } from "@/lib/db";

export type CompletionKind = "application" | "contact" | "role" | "company";

type Labelled = { id: string; label: string };

/** At most this many values go back; the spec caps a response at 100. */
const MAX = 50;

async function labelled(userId: string, kind: CompletionKind, typed: string): Promise<Labelled[]> {
  const contains = typed.trim() ? { contains: typed.trim(), mode: "insensitive" as const } : undefined;
  switch (kind) {
    case "application": {
      const rows = await db.application.findMany({
        where: {
          userId,
          archivedAt: null,
          ...(contains ? { OR: [{ roleTitle: contains }, { company: { name: contains } }] } : {}),
        },
        select: { id: true, roleTitle: true, company: { select: { name: true } } },
        orderBy: { updatedAt: "desc" },
        take: MAX,
      });
      return rows.map((row) => ({ id: row.id, label: `${row.company.name} · ${row.roleTitle}` }));
    }
    case "contact": {
      const rows = await db.contact.findMany({
        where: { userId, archivedAt: null, ...(contains ? { name: contains } : {}) },
        select: { id: true, name: true },
        orderBy: { updatedAt: "desc" },
        take: MAX,
      });
      return rows.map((row) => ({ id: row.id, label: row.name }));
    }
    case "role": {
      const rows = await db.role.findMany({
        where: { userId, ...(contains ? { OR: [{ title: contains }, { company: contains }] } : {}) },
        select: { id: true, title: true, company: true },
        orderBy: [{ isCurrent: "desc" }, { startDate: "desc" }],
        take: MAX,
      });
      return rows.map((row) => ({ id: row.id, label: `${row.title} · ${row.company}` }));
    }
    case "company": {
      const rows = await db.company.findMany({
        where: { userId, archivedAt: null, ...(contains ? { name: contains } : {}) },
        select: { id: true, name: true },
        orderBy: { updatedAt: "desc" },
        take: MAX,
      });
      return rows.map((row) => ({ id: row.id, label: row.name }));
    }
  }
}

/** The labels to offer for what has been typed so far, most recently touched first. */
export async function completeLabels(userId: string, kind: CompletionKind, typed: string): Promise<string[]> {
  const rows = await labelled(userId, kind, typed);
  // A label two records share would resolve to neither, so offering it twice
  // only makes the menu longer.
  return [...new Set(rows.map((row) => row.label))];
}

/**
 * The id a workflow argument means, or null when it cannot say for certain.
 * An id of this person's comes straight back; a label resolves only when one
 * record carries it. A company argument is a name in the workflows, so it is
 * never turned into an id.
 */
export async function resolveLabel(userId: string, kind: Exclude<CompletionKind, "company">, value: string) {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const byId =
    kind === "application"
      ? await db.application.findFirst({ where: { userId, id: trimmed, archivedAt: null }, select: { id: true } })
      : kind === "contact"
        ? await db.contact.findFirst({ where: { userId, id: trimmed, archivedAt: null }, select: { id: true } })
        : await db.role.findFirst({ where: { userId, id: trimmed }, select: { id: true } });
  if (byId) return byId.id;
  // The label's own distinctive part, so the query stays narrow: the role title
  // for an application or a role, the name for a contact.
  const head = kind === "contact" ? trimmed : trimmed.split(" · ")[kind === "application" ? 1 : 0] ?? trimmed;
  const matches = (await labelled(userId, kind, head)).filter(
    (row) => row.label.toLowerCase() === trimmed.toLowerCase(),
  );
  return matches.length === 1 ? matches[0].id : null;
}
