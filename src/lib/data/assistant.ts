import type { AssistantMessage, AssistantThread } from "@prisma/client";
import { db } from "@/lib/db";
import { timeZoneOf } from "@/lib/data/me";
import { civilDay, civilInstant } from "@/lib/time";
import { recordOnPage } from "@/lib/assistant/page-context";

/**
 * Threads for the assistant built into this app.
 *
 * A CLIENT'S TRANSCRIPT, NOT CAREER CONTENT — which is why there is no
 * `list_assistant_threads` tool, no `get_thread` and no `delete_thread`.
 * Claude Desktop's conversations are not in Hired either, and rule zero is
 * satisfied by construction: everything the assistant can DO was already
 * callable from a conversation, because it calls those exact tools.
 *
 * Every function here takes the owning userId first, like everything else in
 * this directory. `instanceAssistantUsage` is the one that does not, and its
 * own comment says why.
 */

export type AssistantThreadRow = {
  id: string;
  title: string;
  createdAt: Date;
  updatedAt: Date;
  messages: number;
};

export type AssistantThreadWithMessages = AssistantThread & { messages: AssistantMessage[] };

/** The first sixty characters of what they said, tidied. Pure. */
export function titleFrom(message: string): string {
  const clean = message.replace(/\s+/g, " ").trim();
  if (!clean) return "New conversation";
  return clean.length > 60 ? `${clean.slice(0, 60)}…` : clean;
}

/**
 * How many conversations are kept, and how many the drawer lists — one number,
 * so every stored thread is one the person can see and delete.
 */
export const THREADS_KEPT = 30;

export async function listThreads(userId: string, limit = THREADS_KEPT): Promise<AssistantThreadRow[]> {
  const rows = await db.assistantThread.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    take: Math.min(Math.max(limit, 1), 100),
    select: {
      id: true,
      title: true,
      createdAt: true,
      updatedAt: true,
      _count: { select: { messages: true } },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    messages: row._count.messages,
  }));
}

export async function getThread(
  userId: string,
  id: string,
): Promise<AssistantThreadWithMessages | null> {
  return db.assistantThread.findFirst({
    where: { id, userId },
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });
}

export async function createThread(userId: string, title: string): Promise<AssistantThread> {
  const created = await db.assistantThread.create({ data: { userId, title: titleFrom(title) } });
  // Past the list's window a thread could be neither seen nor deleted, so the
  // oldest go when a new one starts. Their messages cascade with them.
  const beyond = await db.assistantThread.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    skip: THREADS_KEPT,
    select: { id: true },
  });
  if (beyond.length > 0) {
    await db.assistantThread.deleteMany({ where: { userId, id: { in: beyond.map((row) => row.id) } } });
  }
  return created;
}

export async function appendMessage(
  userId: string,
  threadId: string,
  input: {
    role: "user" | "assistant" | "tool" | "system";
    content: unknown[];
    model?: string;
    inputTokens?: number;
    outputTokens?: number;
    cacheReadTokens?: number;
    cacheWriteTokens?: number;
  },
): Promise<AssistantMessage> {
  const thread = await db.assistantThread.findFirst({
    where: { id: threadId, userId },
    select: { id: true },
  });
  if (!thread) throw new Error("No such conversation.");

  const [message] = await db.$transaction([
    db.assistantMessage.create({
      data: {
        threadId,
        // Denormalised from the thread, and written from nowhere else.
        userId,
        role: input.role,
        content: input.content as object,
        model: input.model ?? "",
        inputTokens: input.inputTokens ?? 0,
        outputTokens: input.outputTokens ?? 0,
        cacheReadTokens: input.cacheReadTokens ?? 0,
        cacheWriteTokens: input.cacheWriteTokens ?? 0,
      },
    }),
    db.assistantThread.update({ where: { id: threadId }, data: { updatedAt: new Date() } }),
  ]);
  return message;
}

export async function deleteThread(userId: string, id: string): Promise<void> {
  const { count } = await db.assistantThread.deleteMany({ where: { id, userId } });
  if (count === 0) throw new Error("No such conversation.");
}

/**
 * How many messages this person has sent since midnight IN THEIR OWN ZONE.
 *
 * Not the server's. A day belongs to the reader, and the stored zone is used
 * verbatim — no `|| "UTC"`, which the decision log records costing the digest
 * eight wrong hours a day.
 */
export async function messagesToday(userId: string, now = new Date()): Promise<number> {
  const zone = await timeZoneOf(userId);
  const dayStart = civilInstant(zone, civilDay(now, zone)) ?? new Date(now.getTime() - 86_400_000);
  // "user" alone. A tool result is stored as "tool" and the loop's own
  // out-of-budget nudge as "system": neither is something anybody sent, and
  // counting them made one question with five tool calls cost six of fifty.
  return db.assistantMessage.count({
    where: { userId, role: "user", createdAt: { gte: dayStart } },
  });
}

/**
 * Instance-wide totals, and the one function here with no leading userId.
 *
 * NOT AN EXCEPTION TO THE ISOLATION RULE, for the same reason users.ts,
 * system.ts and audit.ts are not: it counts rows and sums integers, returns no
 * content of any kind, and is only ever called from an adminOnly tool. An admin
 * manages accounts and what they cost; they never read anybody's conversation,
 * and there is deliberately no function here that would let them.
 */
export async function instanceAssistantUsage(
  since: Date,
): Promise<{
  messages: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  people: number;
}> {
  const [totals, sent, people] = await Promise.all([
    db.assistantMessage.aggregate({
      where: { createdAt: { gte: since } },
      _sum: { inputTokens: true, outputTokens: true, cacheReadTokens: true, cacheWriteTokens: true },
    }),
    // Messages somebody SENT. Tool results and the loop's nudge are rows too,
    // and counting them made one question with five tool calls read as six.
    db.assistantMessage.count({ where: { createdAt: { gte: since }, role: "user" } }),
    db.assistantMessage.findMany({
      where: { createdAt: { gte: since } },
      distinct: ["userId"],
      select: { userId: true },
    }),
  ]);
  return {
    messages: sent,
    inputTokens: totals._sum.inputTokens ?? 0,
    outputTokens: totals._sum.outputTokens ?? 0,
    cacheReadTokens: totals._sum.cacheReadTokens ?? 0,
    cacheWriteTokens: totals._sum.cacheWriteTokens ?? 0,
    people: people.length,
  };
}

// --- The person's own key ----------------------------------------------------

export type AssistantKeyView = {
  set: boolean;
  provider: string;
  /** The last four characters, for recognising it. Never the key. */
  hint: string;
  model: string;
  updatedAt: Date | null;
};

const ANTHROPIC_KEY = /^sk-ant-[A-Za-z0-9_-]{20,}$/;

export async function getAssistantKey(userId: string): Promise<AssistantKeyView> {
  const row = await db.assistantKey.findUnique({ where: { userId } });
  if (!row) return { set: false, provider: "anthropic", hint: "", model: "", updatedAt: null };
  return { set: true, provider: row.provider, hint: row.apiKey.slice(-4), model: row.model, updatedAt: row.updatedAt };
}

/**
 * Save this person's own Anthropic key. Shape-checked, not called out to: a
 * key that is well formed and wrong fails on the first message with the
 * provider's own sentence, which says more than a test call would.
 */
export async function setAssistantKey(
  userId: string,
  input: { apiKey: string; model?: string },
): Promise<AssistantKeyView> {
  const apiKey = input.apiKey.trim();
  if (!ANTHROPIC_KEY.test(apiKey)) {
    throw new Error("That does not look like an Anthropic key. They start sk-ant- and come from console.anthropic.com.");
  }
  const model = (input.model ?? "").trim().slice(0, 100);
  await db.assistantKey.upsert({
    where: { userId },
    create: { userId, apiKey, model, provider: "anthropic" },
    update: { apiKey, model },
  });
  return getAssistantKey(userId);
}

export async function clearAssistantKey(userId: string): Promise<AssistantKeyView> {
  await db.assistantKey.deleteMany({ where: { userId } });
  return getAssistantKey(userId);
}

/**
 * The key and model a turn runs on: theirs when they saved one, else the
 * instance's. `own` decides whether the instance's daily cap applies — a
 * person paying for their own messages is not rationed by somebody else.
 * Only the assistant's own run loop calls this; nothing returns the key.
 */
export async function keyForTurn(
  userId: string,
  instance: { apiKey: string; model: string },
): Promise<{ apiKey: string; model: string; own: boolean } | null> {
  const row = await db.assistantKey.findUnique({ where: { userId } });
  if (row?.apiKey) return { apiKey: row.apiKey, model: row.model || instance.model, own: true };
  if (instance.apiKey.trim()) return { apiKey: instance.apiKey, model: instance.model, own: false };
  return null;
}

// --- What the page is about ---------------------------------------------------

/**
 * One line naming the record on the page they are looking at, or null.
 * Every read is scoped to the caller and excludes archived rows, so a stale
 * link or somebody else's id simply names nothing.
 */
export async function describePage(userId: string, path: string): Promise<string | null> {
  const record = recordOnPage(path);
  if (!record) return null;
  switch (record.kind) {
    case "application":
    case "interview-day": {
      const row = await db.application.findFirst({
        where: { id: record.id, userId, archivedAt: null },
        select: { id: true, roleTitle: true, stage: true, company: { select: { name: true } } },
      });
      if (!row) return null;
      const where = record.kind === "interview-day" ? "the interview day page for " : "";
      return `${where}application ${row.id}: ${row.roleTitle} at ${row.company.name}, stage ${row.stage}`;
    }
    case "company": {
      const row = await db.company.findFirst({
        where: { id: record.id, userId, archivedAt: null },
        select: { id: true, name: true },
      });
      return row ? `company ${row.id}: ${row.name}` : null;
    }
    case "contact": {
      const row = await db.contact.findFirst({
        where: { id: record.id, userId, archivedAt: null },
        select: { id: true, name: true, title: true },
      });
      return row ? `contact ${row.id}: ${row.name}${row.title ? `, ${row.title}` : ""}` : null;
    }
    case "role": {
      const row = await db.role.findFirst({
        where: { id: record.id, userId },
        select: { id: true, title: true, company: true, isCurrent: true },
      });
      return row ? `role ${row.id} in Me: ${row.title} at ${row.company}${row.isCurrent ? " (current)" : ""}` : null;
    }
    case "resume": {
      const row = await db.resume.findFirst({
        where: { id: record.id, userId },
        select: { id: true, name: true },
      });
      return row ? `resume ${row.id}: "${row.name}"` : null;
    }
  }
}
