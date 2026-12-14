import { db } from "@/lib/db";
import { feedRanges } from "@/lib/data/feed";
import { getSearchPlan } from "@/lib/data/search-plan";
import { titleMatch } from "@/lib/feed-score";
import { median, parseSalary, titleFamily } from "@/lib/salary";

/**
 * What roles like the ones this person wants actually pay, from their own
 * data and nothing else: the advertised range on every posting on their board,
 * every range the jobs feed has seen on the boards they watch, and every offer
 * they have recorded.
 *
 * No market data, on purpose. A paid salary feed costs money every month and
 * comes with a licence; a scraped one is somebody else's numbers with nobody's
 * name on them. What a person has collected themselves is small but it is
 * real, and every number here can be traced to the posting or the offer it
 * came from. The reply says how many rows stand behind each figure so nobody
 * quotes a median of two as a market rate.
 *
 * Figures are a year's pay — an hourly range is annualized at 2,080 hours by
 * src/lib/salary.ts — and two currencies never share a row.
 */

type Point = {
  source: "posting" | "feed" | "offer";
  title: string;
  company: string;
  location: string;
  min: number;
  max: number;
  currency: string;
};

export type SalaryGroup = {
  /** The title, lower-cased with levels and suffixes dropped. */
  title: string;
  currency: string;
  count: number;
  postings: number;
  offers: { company: string; base: number }[];
  medianMin: number | null;
  medianMax: number | null;
  lowest: number;
  highest: number;
  /** The places these came from, most common first. */
  locations: { location: string; count: number; medianMax: number | null }[];
  /** Of the advertised ranges here, how many reach the plan's floor. Null with no floor. */
  reachFloor: { count: number; of: number } | null;
};

export type SalaryPicture = {
  groups: SalaryGroup[];
  /** Every row behind a title in the plan, as one group per currency. */
  forPlan: SalaryGroup[];
  sources: { postings: number; feed: number; offers: number };
  floor: { amount: number; currency: string } | null;
  note: string;
};

function placeOf(location: string, workMode: string): string {
  if (/remote/i.test(workMode) || /^\s*remote/i.test(location)) return "Remote";
  return location.split(/[;|]/)[0].trim() || "Not given";
}

async function points(userId: string): Promise<Point[]> {
  const [applications, offers, feed] = await Promise.all([
    db.application.findMany({
      // Archive filter, spelled by hand.
      where: { userId, archivedAt: null, salaryRange: { not: "" } },
      select: {
        roleTitle: true,
        salaryRange: true,
        location: true,
        workMode: true,
        company: { select: { name: true } },
      },
    }),
    db.offer.findMany({
      // Offer has no archivedAt; it follows its application.
      where: {
        userId,
        baseAmount: { gt: 0 },
        application: { archivedAt: null },
      },
      select: {
        baseAmount: true,
        currency: true,
        applicationId: true,
        receivedAt: true,
        application: {
          select: {
            roleTitle: true,
            location: true,
            workMode: true,
            company: { select: { name: true } },
          },
        },
      },
      orderBy: { receivedAt: "desc" },
    }),
    feedRanges(userId),
  ]);

  const out: Point[] = [];
  for (const row of applications) {
    const parsed = parseSalary(row.salaryRange);
    if (!parsed) continue;
    out.push({
      source: "posting",
      title: row.roleTitle,
      company: row.company.name,
      location: placeOf(row.location, row.workMode),
      min: parsed.annualMin,
      max: parsed.annualMax,
      currency: parsed.currency,
    });
  }
  // The newest offer per application: a revised offer replaces the first.
  const seen = new Set<string>();
  for (const row of offers) {
    if (seen.has(row.applicationId)) continue;
    seen.add(row.applicationId);
    out.push({
      source: "offer",
      title: row.application.roleTitle,
      company: row.application.company.name,
      location: placeOf(row.application.location, row.application.workMode),
      min: row.baseAmount,
      max: row.baseAmount,
      currency: row.currency,
    });
  }
  for (const row of feed) {
    if (row.salaryMin === null || row.salaryMax === null) continue;
    out.push({
      source: "feed",
      title: row.title,
      company: row.company.name,
      location: placeOf(row.location, row.workMode),
      min: row.salaryMin,
      max: row.salaryMax,
      currency: row.salaryCurrency,
    });
  }
  return out;
}

function summarize(
  title: string,
  currency: string,
  rows: Point[],
  floor: { amount: number; currency: string } | null,
): SalaryGroup {
  const advertised = rows.filter((row) => row.source !== "offer");
  const byPlace = new Map<string, Point[]>();
  for (const row of rows)
    byPlace.set(row.location, [...(byPlace.get(row.location) ?? []), row]);
  const floorApplies =
    floor && (!floor.currency || !currency || floor.currency === currency);
  return {
    title,
    currency,
    count: rows.length,
    postings: advertised.length,
    offers: rows
      .filter((row) => row.source === "offer")
      .map((row) => ({ company: row.company, base: row.max })),
    medianMin: median(advertised.map((row) => row.min)),
    medianMax: median(advertised.map((row) => row.max)),
    lowest: Math.min(...rows.map((row) => row.min)),
    highest: Math.max(...rows.map((row) => row.max)),
    locations: [...byPlace.entries()]
      .map(([location, list]) => ({
        location,
        count: list.length,
        medianMax: median(list.map((row) => row.max)),
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6),
    reachFloor:
      floor && floorApplies
        ? {
            count: advertised.filter((row) => row.max >= floor.amount).length,
            of: advertised.length,
          }
        : null,
  };
}

function grouped(
  rows: Point[],
  keyOf: (row: Point) => string,
  floor: SalaryPicture["floor"],
): SalaryGroup[] {
  const groups = new Map<string, Point[]>();
  for (const row of rows) {
    const key = `${keyOf(row)}\u0000${row.currency}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.entries()]
    .map(([key, list]) => {
      const [title, currency] = key.split("\u0000");
      return summarize(title, currency, list, floor);
    })
    .sort((a, b) => b.count - a.count || a.title.localeCompare(b.title));
}

/**
 * The picture, optionally narrowed to one title (every word of it in the
 * role's title) and one place (a substring of the location, or "remote").
 */
export async function salaryPicture(
  userId: string,
  options?: { title?: string; location?: string; limit?: number },
): Promise<SalaryPicture> {
  const [all, plan] = await Promise.all([
    points(userId),
    getSearchPlan(userId),
  ]);
  const floor =
    plan.salaryFloor !== null
      ? { amount: plan.salaryFloor, currency: plan.salaryCurrency }
      : null;

  const title = options?.title?.trim();
  const place = options?.location?.trim().toLowerCase();
  const rows = all.filter(
    (row) =>
      (!title || titleMatch(row.title, [title]).kind === "exact") &&
      (!place || row.location.toLowerCase().includes(place)),
  );

  const limit = Math.min(Math.max(options?.limit ?? 15, 1), 50);
  const groups = grouped(
    rows,
    (row) => titleFamily(row.title) || row.title.toLowerCase(),
    floor,
  ).slice(0, limit);
  const planRows =
    plan.titles.length > 0
      ? rows.filter(
          (row) => titleMatch(row.title, plan.titles).kind === "exact",
        )
      : [];
  const forPlan = grouped(planRows, () => plan.titles.join(" / "), floor);

  const sources = {
    postings: rows.filter((row) => row.source === "posting").length,
    feed: rows.filter((row) => row.source === "feed").length,
    offers: rows.filter((row) => row.source === "offer").length,
  };
  const total = sources.postings + sources.feed + sources.offers;
  return {
    groups,
    forPlan,
    sources,
    floor,
    note:
      total === 0
        ? "No pay figures on file yet. Ranges come from postings on the board (the salary range field), from roles the jobs feed found on watched boards, and from recorded offers."
        : total < 5
          ? `Only ${total} figures stand behind this. Read it as a handful of examples, not a market rate.`
          : "Every figure is a year's pay from their own postings, feed and offers. Medians are of advertised ranges; offers are listed on their own.",
  };
}

/**
 * The rows that bear on one offer: the same title, other companies. For
 * offer_briefing, which used to know only what this one posting advertised.
 */
export async function comparablesFor(
  userId: string,
  roleTitle: string,
  company: string,
) {
  const all = await points(userId);
  const family = titleFamily(roleTitle);
  const rows = all.filter(
    (row) =>
      row.company.toLowerCase() !== company.toLowerCase() &&
      (titleFamily(row.title) === family ||
        titleMatch(row.title, [roleTitle]).kind === "exact"),
  );
  const plan = await getSearchPlan(userId);
  const floor =
    plan.salaryFloor !== null
      ? { amount: plan.salaryFloor, currency: plan.salaryCurrency }
      : null;
  return {
    groups: grouped(rows, () => family || roleTitle.toLowerCase(), floor),
    floor,
    count: rows.length,
  };
}
