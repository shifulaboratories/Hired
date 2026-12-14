import { db } from "@/lib/db";
import { timeZoneOf } from "@/lib/data/me";
import { rateOf } from "@/lib/rates";
import { civilDay, instantAt } from "@/lib/time";
import type { WrappedStats } from "@/lib/wrapped-card";

/**
 * One year of one person's search, counted for the wrapped card.
 *
 * A year is the person's own calendar year, in their time zone, so an
 * application sent at 11pm on New Year's Eve lands in the year they sent it.
 * Archived applications are left out like everywhere else: archiving is how
 * somebody says a row should not count.
 */

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** The instant a civil year starts in a time zone. */
function yearStart(year: number, timeZone: string): Date {
  return instantAt(timeZone, year, 1, 1, 0, 0, 0, 0);
}

export async function searchWrapped(
  userId: string,
  options: { year?: number; nameCompany?: boolean } = {},
): Promise<WrappedStats> {
  const zone = await timeZoneOf(userId);
  const year =
    options.year ?? Number(civilDay(new Date(), zone).slice(0, 4));
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new Error("Pick a year between 2000 and 2100.");
  const from = yearStart(year, zone);
  const to = yearStart(year + 1, zone);

  const [applications, rounds, transitions] = await Promise.all([
    db.application.findMany({
      where: { userId, archivedAt: null, appliedAt: { gte: from, lt: to } },
      select: {
        id: true,
        stage: true,
        appliedAt: true,
        interviewRound: true,
        companyId: true,
        company: { select: { name: true } },
      },
    }),
    db.interview.count({
      where: {
        userId,
        application: { archivedAt: null },
        OR: [
          { scheduledAt: { gte: from, lt: to } },
          { scheduledAt: null, createdAt: { gte: from, lt: to } },
        ],
      },
    }),
    db.activity.findMany({
      where: {
        userId,
        toStage: { in: ["INTERVIEWING", "OFFER", "ACCEPTED"] },
        application: { archivedAt: null },
      },
      select: { applicationId: true, toStage: true, occurredAt: true },
    }),
  ]);

  const reached = new Map<string, Set<string>>();
  for (const row of transitions) {
    if (!row.applicationId) continue;
    const set = reached.get(row.applicationId) ?? new Set<string>();
    set.add(row.toStage ?? "");
    reached.set(row.applicationId, set);
  }

  let interviewed = 0;
  let offers = 0;
  let roundsFromApplications = 0;
  const perMonth = new Array<number>(12).fill(0);
  for (const app of applications) {
    const seen = reached.get(app.id) ?? new Set<string>();
    const offered = app.stage === "OFFER" || app.stage === "ACCEPTED" || seen.has("OFFER") || seen.has("ACCEPTED");
    const talked = offered || app.interviewRound > 0 || app.stage === "INTERVIEWING" || seen.has("INTERVIEWING");
    if (talked) interviewed += 1;
    if (offered) offers += 1;
    roundsFromApplications += app.interviewRound;
    if (app.appliedAt) perMonth[Number(civilDay(app.appliedAt, zone).slice(5, 7)) - 1] += 1;
  }

  // The accepted job may have been applied to the year before; what counts is
  // that it was accepted in this one.
  const acceptedRow = transitions.find(
    (row) => row.toStage === "ACCEPTED" && row.occurredAt >= from && row.occurredAt < to,
  );
  const acceptedApp = acceptedRow?.applicationId
    ? await db.application.findFirst({
        where: { id: acceptedRow.applicationId, userId, archivedAt: null },
        select: { company: { select: { name: true } } },
      })
    : null;

  const busiest = perMonth.reduce((best, count, index) => (count > perMonth[best] ? index : best), 0);

  return {
    year,
    applied: applications.length,
    interviewed,
    // Rounds recorded before the Interview model existed live only as a number
    // on the application; take whichever record is fuller.
    rounds: Math.max(rounds, roundsFromApplications),
    offers,
    responseRate: rateOf(interviewed, applications.length),
    companies: new Set(applications.map((app) => app.companyId)).size,
    busiestMonth: applications.length > 0 ? MONTHS[busiest] : "",
    accepted: Boolean(acceptedApp),
    acceptedAt: options.nameCompany && acceptedApp ? acceptedApp.company.name : "",
  };
}
