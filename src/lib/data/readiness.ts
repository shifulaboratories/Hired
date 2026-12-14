/**
 * How ready each application is to get an answer: a tailored resume, a letter,
 * a referral asked for, a follow-up on the calendar.
 *
 * Three small grouped reads for a whole board rather than a field on every
 * application read, so the board's main query stays as narrow as it is and
 * the dots load after the cards paint. userId first and on every query, like
 * the rest of src/lib/data. The rule for what the four dots mean is
 * src/lib/next-step.ts; this only gathers the facts. An assistant gets the
 * same facts from get_application, list_letters and list_referrals.
 */
import { db } from "@/lib/db";
import type { Readiness } from "@/lib/next-step";

export async function readinessByApplication(userId: string, ids: string[]) {
  const out = new Map<string, Readiness>();
  if (ids.length === 0) return out;
  const unique = [...new Set(ids)].slice(0, 500);

  const [applications, letters, referrals] = await Promise.all([
    // Archive filter: a binned application has no card to put dots on.
    db.application.findMany({
      where: { userId, id: { in: unique }, archivedAt: null },
      select: { id: true, nextFollowUpAt: true, resume: { select: { baseResumeId: true } } },
    }),
    db.letter.groupBy({
      by: ["applicationId"],
      where: { userId, applicationId: { in: unique } },
      _count: { _all: true },
    }),
    db.referral.groupBy({
      by: ["applicationId"],
      where: { userId, applicationId: { in: unique } },
      _count: { _all: true },
    }),
  ]);

  const lettered = new Set(letters.map((row) => row.applicationId));
  const referred = new Set(referrals.map((row) => row.applicationId));
  for (const application of applications) {
    out.set(application.id, {
      // Tailored means made for this job from a base, which is what
      // tailor_resume_for_application produces. A base resume attached as-is
      // is a resume, not a tailored one.
      tailored: Boolean(application.resume?.baseResumeId),
      letter: lettered.has(application.id),
      referral: referred.has(application.id),
      followUp: application.nextFollowUpAt !== null,
    });
  }
  return out;
}
