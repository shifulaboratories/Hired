import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

/**
 * How much the instance is used, for the person who runs it.
 *
 * Two halves with two shapes. `recordUsage` writes one person's counter, so it
 * takes that userId first like every per-person write in this directory.
 * `instanceUsage` is the instance talking about itself — aggregates, the
 * database's size, which tools are called — and follows users.ts and
 * system.ts: no userId, admins only. It names people only as accounts (an
 * email and how active they were), never what they did, which is the line
 * "admins manage accounts, never content" draws.
 *
 * Counters, not an event log: one row per person per day, bumped with a
 * single upsert, so a busy day is a few hundred rows a year rather than a few
 * hundred thousand. Days are UTC — this is an operator's chart, and a member's
 * time zone does not decide which of the operator's days a call landed on.
 */

const COLUMNS = { tool: "toolCalls", api: "apiCalls", page: "pageViews" } as const;
export type UsageKind = keyof typeof COLUMNS;

const KEEP_DAYS = 400;

/** Bump one counter. Never awaited by a request and never throws. */
export function recordUsage(userId: string, kind: UsageKind): void {
  const column = Prisma.raw(`"${COLUMNS[kind]}"`);
  void db
    .$executeRaw`
      INSERT INTO "UsageDay" ("day", "userId", ${column})
      VALUES (CURRENT_DATE AT TIME ZONE 'UTC', ${userId}, 1)
      ON CONFLICT ("day", "userId") DO UPDATE SET ${column} = "UsageDay".${column} + 1`
    .catch(() => {});
}

export type UsageReport = {
  days: number;
  series: { day: string; activePeople: number; toolCalls: number; apiCalls: number; pageViews: number }[];
  totals: { toolCalls: number; apiCalls: number; pageViews: number };
  active: { today: number; week: number; month: number };
  people: { email: string; name: string; activeDays: number; toolCalls: number; pageViews: number; lastActive: string }[];
  topTools: { tool: string; calls: number; failed: number }[];
  storage: { databaseBytes: number; attachmentBytes: number; tables: { table: string; bytes: number; rows: number }[] };
  signups: { day: string; count: number }[];
};

function isoDay(date: Date) {
  return date.toISOString().slice(0, 10);
}

/** Instance-level. The usage dashboard and admin_instance_stats with `days`. */
export async function instanceUsage(days = 30): Promise<UsageReport> {
  const span = Math.min(Math.max(Math.trunc(days) || 30, 1), 365);
  const today = new Date(`${isoDay(new Date())}T00:00:00Z`);
  const since = new Date(today.getTime() - (span - 1) * 86_400_000);

  // The sweep rides the read, like toolLatency's: this table is read rarely
  // and only by an admin, and needs no scheduler of its own.
  await db.usageDay
    .deleteMany({ where: { day: { lt: new Date(today.getTime() - KEEP_DAYS * 86_400_000) } } })
    .catch(() => undefined);

  const [rows, perPerson, monthActive, weekActive, tools, size, tables, attachments, joined] = await Promise.all([
    db.usageDay.groupBy({
      by: ["day"],
      where: { day: { gte: since } },
      _count: { userId: true },
      _sum: { toolCalls: true, apiCalls: true, pageViews: true },
      orderBy: { day: "asc" },
    }),
    db.usageDay.groupBy({
      by: ["userId"],
      where: { day: { gte: since } },
      _count: { day: true },
      _sum: { toolCalls: true, pageViews: true },
      _max: { day: true },
      orderBy: { _count: { day: "desc" } },
      take: 25,
    }),
    db.usageDay.findMany({
      where: { day: { gte: new Date(today.getTime() - 29 * 86_400_000) } },
      distinct: ["userId"],
      select: { userId: true },
    }),
    db.usageDay.findMany({
      where: { day: { gte: new Date(today.getTime() - 6 * 86_400_000) } },
      distinct: ["userId"],
      select: { userId: true },
    }),
    db.toolTiming.groupBy({
      by: ["tool"],
      _count: { tool: true },
      orderBy: { _count: { tool: "desc" } },
      take: 15,
    }),
    db.$queryRaw<{ bytes: bigint }[]>`SELECT pg_database_size(current_database()) AS bytes`,
    db.$queryRaw<{ table: string; bytes: bigint; rows: bigint }[]>`
      SELECT c.relname AS "table", pg_total_relation_size(c.oid) AS bytes, GREATEST(c.reltuples, 0)::bigint AS rows
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relkind = 'r' AND n.nspname = current_schema() AND c.relname <> '_prisma_migrations'
      ORDER BY pg_total_relation_size(c.oid) DESC LIMIT 10`,
    db.attachment.aggregate({ _sum: { size: true } }),
    db.$queryRaw<{ day: Date; count: bigint }[]>`
      SELECT date_trunc('day', "createdAt") AS day, COUNT(*) AS count FROM "User"
      WHERE "createdAt" >= ${since} AND "passwordHash" <> '' GROUP BY 1 ORDER BY 1`,
  ]);
  const failedByTool = await db.toolTiming.groupBy({
    by: ["tool"],
    where: { ok: false, tool: { in: tools.map((row) => row.tool) } },
    _count: { tool: true },
  });

  const byDay = new Map(rows.map((row) => [isoDay(row.day), row]));
  const series: UsageReport["series"] = [];
  for (let i = 0; i < span; i += 1) {
    const day = isoDay(new Date(since.getTime() + i * 86_400_000));
    const row = byDay.get(day);
    series.push({
      day,
      activePeople: row?._count.userId ?? 0,
      toolCalls: row?._sum.toolCalls ?? 0,
      apiCalls: row?._sum.apiCalls ?? 0,
      pageViews: row?._sum.pageViews ?? 0,
    });
  }

  const accounts = await db.user.findMany({
    where: { id: { in: perPerson.map((row) => row.userId) } },
    select: { id: true, email: true, name: true },
  });
  const accountById = new Map(accounts.map((account) => [account.id, account]));

  return {
    days: span,
    series,
    totals: {
      toolCalls: series.reduce((sum, day) => sum + day.toolCalls, 0),
      apiCalls: series.reduce((sum, day) => sum + day.apiCalls, 0),
      pageViews: series.reduce((sum, day) => sum + day.pageViews, 0),
    },
    active: { today: series.at(-1)?.activePeople ?? 0, week: weekActive.length, month: monthActive.length },
    people: perPerson.map((row) => ({
      email: accountById.get(row.userId)?.email ?? "",
      name: accountById.get(row.userId)?.name ?? "",
      activeDays: row._count.day,
      toolCalls: row._sum.toolCalls ?? 0,
      pageViews: row._sum.pageViews ?? 0,
      lastActive: row._max.day ? isoDay(row._max.day) : "",
    })),
    topTools: tools.map((row) => ({
      tool: row.tool,
      calls: row._count.tool,
      failed: failedByTool.find((failed) => failed.tool === row.tool)?._count.tool ?? 0,
    })),
    storage: {
      databaseBytes: Number(size[0]?.bytes ?? 0),
      attachmentBytes: attachments._sum.size ?? 0,
      tables: tables.map((row) => ({ table: row.table, bytes: Number(row.bytes), rows: Number(row.rows) })),
    },
    signups: joined.map((row) => ({ day: isoDay(row.day), count: Number(row.count) })),
  };
}
