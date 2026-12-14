import type { Answer, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { bestAnswer, questionSimilarity } from "@/lib/answer-match";

/**
 * The answers bank: finished text for the questions application forms keep
 * asking, each one traceable to where it came from.
 *
 * The no-fabrication rule applies here as hard as it does to a resume, and
 * more quietly: an answer is pasted into a form by the browser extension, often
 * without anyone re-reading it. So an answer is never saved without evidence,
 * every id in that evidence is checked to be this person's, and an answer the
 * person wrote themselves says so with a "stated" reference rather than
 * pretending to rest on a role.
 */

export const EVIDENCE_KINDS = ["role", "highlight", "note", "project", "profile", "stated"] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

export type EvidenceRef = {
  kind: EvidenceKind;
  /** The row it points at. Empty for "profile" and "stated", which have none. */
  id: string;
  /** The words it rests on, so the reference reads after the row changes. */
  quote: string;
};

export type AnswerView = {
  id: string;
  question: string;
  aliases: string[];
  answer: string;
  evidence: EvidenceRef[];
  uses: number;
  lastUsedAt: Date | null;
  updatedAt: Date;
};

export type AnswerInput = {
  question: string;
  answer: string;
  aliases?: string[];
  evidence: EvidenceRef[];
};

const QUESTION_MAX = 500;
const ANSWER_MAX = 10_000;
const QUOTE_MAX = 500;

function readEvidence(value: Prisma.JsonValue): EvidenceRef[] {
  if (!Array.isArray(value)) return [];
  const out: EvidenceRef[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    const kind = String(row.kind ?? "") as EvidenceKind;
    if (!EVIDENCE_KINDS.includes(kind)) continue;
    out.push({ kind, id: String(row.id ?? ""), quote: String(row.quote ?? "") });
  }
  return out;
}

function toView(row: Answer): AnswerView {
  return {
    id: row.id,
    question: row.question,
    aliases: row.aliases,
    answer: row.answer,
    evidence: readEvidence(row.evidence),
    uses: row.uses,
    lastUsedAt: row.lastUsedAt,
    updatedAt: row.updatedAt,
  };
}

function cleanAliases(aliases: string[] | undefined, question: string): string[] {
  const seen = new Set([question.trim().toLowerCase()]);
  const out: string[] = [];
  for (const alias of aliases ?? []) {
    const trimmed = alias.trim().slice(0, QUESTION_MAX);
    if (!trimmed || seen.has(trimmed.toLowerCase())) continue;
    seen.add(trimmed.toLowerCase());
    out.push(trimmed);
  }
  return out.slice(0, 20);
}

/**
 * Every reference checked against this person's own rows. A reference to a
 * row that is not theirs, or not there, is refused by name rather than
 * dropped: a dropped reference is an answer that looks traced and is not.
 */
async function checkEvidence(userId: string, evidence: EvidenceRef[]): Promise<EvidenceRef[]> {
  if (!Array.isArray(evidence) || evidence.length === 0) {
    throw new Error(
      "An answer needs evidence: at least one reference to a role, highlight, note, project or the profile it rests on, or a \"stated\" reference quoting what the person told you.",
    );
  }
  const out: EvidenceRef[] = [];
  for (const raw of evidence) {
    const kind = String(raw?.kind ?? "") as EvidenceKind;
    if (!EVIDENCE_KINDS.includes(kind)) {
      throw new Error(`Unknown evidence kind "${raw?.kind}". Use one of: ${EVIDENCE_KINDS.join(", ")}.`);
    }
    const id = String(raw?.id ?? "").trim();
    const quote = String(raw?.quote ?? "").trim().slice(0, QUOTE_MAX);
    if (kind === "stated" || kind === "profile") {
      if (!quote) throw new Error(`A "${kind}" reference needs a quote: the words the answer rests on.`);
      out.push({ kind, id: "", quote });
      continue;
    }
    if (!id) throw new Error(`A "${kind}" reference needs the id of that ${kind}.`);
    const where = { id, userId };
    const found =
      kind === "role"
        ? await db.role.findFirst({ where, select: { id: true } })
        : kind === "highlight"
          ? await db.highlight.findFirst({ where, select: { id: true } })
          : kind === "note"
            ? await db.note.findFirst({ where, select: { id: true } })
            : await db.project.findFirst({ where, select: { id: true } });
    if (!found) throw new Error(`No ${kind} with id ${id}.`);
    out.push({ kind, id, quote });
  }
  return out;
}

function checkText(input: { question?: string; answer?: string }) {
  if (input.question !== undefined && !input.question.trim()) throw new Error("The question is empty.");
  if (input.answer !== undefined && !input.answer.trim()) throw new Error("The answer is empty.");
}

/**
 * The bank, newest first, or ranked against a question when `query` is given.
 * A ranked list keeps only answers that share words with the query, best
 * first, each with its score; `match` is the one the extension would fill.
 */
export async function listAnswers(
  userId: string,
  options: { query?: string; limit?: number } = {},
): Promise<{ answers: (AnswerView & { score?: number })[]; match: string | null }> {
  const rows = await db.answer.findMany({ where: { userId }, orderBy: { updatedAt: "desc" } });
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const query = options.query?.trim() ?? "";
  if (!query) return { answers: rows.slice(0, limit).map(toView), match: null };

  const scored = rows
    .map((row) => ({
      ...toView(row),
      score:
        Math.round(
          Math.max(...[row.question, ...row.aliases].map((phrase) => questionSimilarity(query, phrase))) * 100,
        ) / 100,
    }))
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score);
  const best = bestAnswer(query, rows);
  return { answers: scored.slice(0, limit), match: best?.id ?? null };
}

export async function countAnswers(userId: string): Promise<number> {
  return db.answer.count({ where: { userId } });
}

export async function getAnswer(userId: string, id: string): Promise<AnswerView> {
  const row = await db.answer.findFirst({ where: { id, userId } });
  if (!row) throw new Error(`No answer with id ${id}`);
  return toView(row);
}

export async function createAnswer(userId: string, input: AnswerInput): Promise<AnswerView> {
  checkText(input);
  const evidence = await checkEvidence(userId, input.evidence);
  const question = input.question.trim().slice(0, QUESTION_MAX);
  const row = await db.answer.create({
    data: {
      userId,
      question,
      answer: input.answer.trim().slice(0, ANSWER_MAX),
      aliases: cleanAliases(input.aliases, question),
      evidence,
    },
  });
  return toView(row);
}

/**
 * A partial update: what is left out is kept. `evidence`, when sent, REPLACES
 * the list, and is checked like a new one; `aliases` replaces too.
 */
export async function updateAnswer(
  userId: string,
  id: string,
  patch: Partial<AnswerInput>,
): Promise<AnswerView> {
  const existing = await db.answer.findFirst({ where: { id, userId } });
  if (!existing) throw new Error(`No answer with id ${id}`);
  checkText(patch);
  const question = patch.question !== undefined ? patch.question.trim().slice(0, QUESTION_MAX) : existing.question;
  const data: Prisma.AnswerUpdateInput = {};
  if (patch.question !== undefined) data.question = question;
  if (patch.answer !== undefined) data.answer = patch.answer.trim().slice(0, ANSWER_MAX);
  if (patch.aliases !== undefined) data.aliases = cleanAliases(patch.aliases, question);
  if (patch.evidence !== undefined) data.evidence = await checkEvidence(userId, patch.evidence);
  const row = await db.answer.update({ where: { id: existing.id }, data });
  return toView(row);
}

export async function deleteAnswer(userId: string, id: string): Promise<{ id: string; deleted: boolean }> {
  const { count } = await db.answer.deleteMany({ where: { id, userId } });
  if (count === 0) throw new Error(`No answer with id ${id}`);
  return { id, deleted: true };
}

/**
 * The extension's read: for each label found on a form, the answer it would
 * fill, or nothing. Labels are capped so a page with a thousand inputs cannot
 * turn one request into a thousand comparisons per answer.
 */
export async function matchQuestions(
  userId: string,
  questions: string[],
): Promise<{ question: string; answerId: string; answer: string; score: number }[]> {
  const rows = await db.answer.findMany({ where: { userId } });
  if (rows.length === 0) return [];
  const byId = new Map(rows.map((row) => [row.id, row]));
  const out: { question: string; answerId: string; answer: string; score: number }[] = [];
  for (const question of questions.slice(0, 100)) {
    const label = String(question ?? "").slice(0, QUESTION_MAX);
    const best = bestAnswer(label, rows);
    if (!best) continue;
    out.push({ question: label, answerId: best.id, answer: byId.get(best.id)!.answer, score: best.score });
  }
  return out;
}

/** The extension filled these. Counted so the bank can show what earns its place. */
export async function recordAnswerUse(userId: string, ids: string[]): Promise<{ recorded: number }> {
  const unique = [...new Set(ids)].slice(0, 100);
  if (unique.length === 0) return { recorded: 0 };
  const { count } = await db.answer.updateMany({
    where: { userId, id: { in: unique } },
    data: { uses: { increment: 1 }, lastUsedAt: new Date() },
  });
  return { recorded: count };
}
