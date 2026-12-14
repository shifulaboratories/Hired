/**
 * How many applications went out since a moment, for the opt-in weekly target
 * on Today. Counts what was sent, wherever it has got to since, so a job that
 * was rejected on Thursday still counts toward Monday's effort. The archive
 * filter is spelled by hand: a binned application is one the person decided
 * not to count. pipeline_stats answers the same question over MCP.
 */
import { db } from "@/lib/db";

export async function applicationsSentSince(userId: string, since: Date) {
  return db.application.count({
    where: { userId, archivedAt: null, appliedAt: { gte: since } },
  });
}
