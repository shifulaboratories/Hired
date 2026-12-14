import type { SearchPlan } from "@prisma/client";
import { db } from "@/lib/db";
import { timeZoneOf } from "@/lib/data/me";
import { civilDay, startOfWeek, weekdayIn } from "@/lib/time";
import { titleMatch, type PlanForScore } from "@/lib/feed-score";
import { MAX_AMOUNT } from "@/lib/money";

/**
 * The search plan: what this person is looking for, set once, and the week
 * read back against it.
 *
 * One row per person. Every field is optional on the way in and a patch on the
 * way through: a field that is sent replaces what was there, a field that is
 * left out is kept. The lists replace whole, like update_company_watch's
 * filters, because "add one title" is a read and a write the assistant can do
 * and "which of these did you mean to drop" is a question nobody can answer
 * from a merge.
 *
 * The retro is the plan's other half. A plan nobody checks against is a wish,
 * so `planWeek` counts what actually happened in a week — applications sent,
 * people contacted, interviews, what the feed found and what was done with it
 * — and says in a sentence or two where the week fell short of what was meant.
 * It writes nothing; it is a reading.
 */

export type PlanInput = {
  titles?: string[];
  locations?: string[];
  companies?: string[];
  /** A year's pay. Null clears it. */
  salaryFloor?: number | null;
  salaryCurrency?: string;
  weeklyApplications?: number;
  weeklyOutreach?: number;
  notes?: string;
};

export type PlanView = Omit<SearchPlan, "userId" | "id" | "createdAt"> & {
  exists: boolean;
};

const EMPTY: PlanView = {
  exists: false,
  titles: [],
  locations: [],
  companies: [],
  salaryFloor: null,
  salaryCurrency: "",
  weeklyApplications: 0,
  weeklyOutreach: 0,
  notes: "",
  updatedAt: new Date(0),
};

/** Trimmed, de-duplicated case-insensitively, capped. A plan is a short list. */
function cleanList(
  values: string[] | undefined,
  field: string,
): string[] | undefined {
  if (values === undefined) return undefined;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const value = String(raw).trim().slice(0, 120);
    const key = value.toLowerCase();
    if (!value || seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  if (out.length > 30)
    throw new Error(
      `${field} takes at most 30 entries. A plan is a short list.`,
    );
  return out;
}

function cleanCount(
  value: number | undefined,
  field: string,
): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isInteger(value) || value < 0 || value > 200) {
    throw new Error(
      `${field} must be a whole number from 0 to 200. Zero means no target.`,
    );
  }
  return value;
}

export async function getSearchPlan(userId: string): Promise<PlanView> {
  const row = await db.searchPlan.findUnique({ where: { userId } });
  if (!row) return EMPTY;
  const { id: _id, userId: _user, createdAt: _created, ...rest } = row;
  return { ...rest, exists: true };
}

export async function setSearchPlan(
  userId: string,
  input: PlanInput,
): Promise<PlanView> {
  const floor = input.salaryFloor;
  if (
    floor !== undefined &&
    floor !== null &&
    (!Number.isInteger(floor) || floor < 0 || floor > MAX_AMOUNT)
  ) {
    throw new Error(
      "salary_floor is a year's pay as a whole number, like 150000. Pass null to clear it.",
    );
  }
  const currency = input.salaryCurrency?.trim().toUpperCase();
  if (currency && !/^[A-Z]{3}$/.test(currency)) {
    throw new Error(
      "salary_currency is a three-letter code, like USD, GBP or EUR.",
    );
  }
  const data = {
    ...(input.titles !== undefined
      ? { titles: cleanList(input.titles, "titles") }
      : {}),
    ...(input.locations !== undefined
      ? { locations: cleanList(input.locations, "locations") }
      : {}),
    ...(input.companies !== undefined
      ? { companies: cleanList(input.companies, "companies") }
      : {}),
    ...(floor !== undefined ? { salaryFloor: floor } : {}),
    ...(currency !== undefined ? { salaryCurrency: currency } : {}),
    ...(input.weeklyApplications !== undefined
      ? {
          weeklyApplications: cleanCount(
            input.weeklyApplications,
            "weekly_applications",
          ),
        }
      : {}),
    ...(input.weeklyOutreach !== undefined
      ? { weeklyOutreach: cleanCount(input.weeklyOutreach, "weekly_outreach") }
      : {}),
    ...(input.notes !== undefined
      ? { notes: input.notes.slice(0, 4_000) }
      : {}),
  };
  await db.searchPlan.upsert({
    where: { userId },
    create: { userId, ...data },
    update: data,
  });
  return getSearchPlan(userId);
}

/** The plan as the scorer reads it. A person with no plan scores neutrally. */
export function planForScore(
  plan: Pick<
    PlanView,
    "titles" | "locations" | "companies" | "salaryFloor" | "salaryCurrency"
  >,
): PlanForScore {
  return {
    titles: plan.titles,
    locations: plan.locations,
    companies: plan.companies,
    salaryFloor: plan.salaryFloor,
    salaryCurrency: plan.salaryCurrency,
  };
}

// ---------------------------------------------------------------------------
// The week against the plan
// ---------------------------------------------------------------------------

/** What counts as reaching out to a person. Things the person did, not things done to them. */
const OUTREACH_TYPES = [
  "OUTREACH",
  "EMAIL_SENT",
  "REFERRAL",
  "FOLLOW_UP",
] as const;

export type PlanWeek = {
  /** Monday, in their zone, as YYYY-MM-DD. */
  weekOf: string;
  /** True from Friday on, when the retro is the thing worth reading. */
  isRetroDay: boolean;
  plan: PlanView;
  sent: { actual: number; target: number };
  outreach: { actual: number; target: number };
  interviews: number;
  feed: { found: number; captured: number; dismissed: number; waiting: number };
  /** Each plan title, and how many applications this week went to it. */
  titles: { title: string; sent: number }[];
  /** Target companies with nothing on the board at all. */
  untouchedCompanies: string[];
  /** Two to four sentences. What to read out. */
  lines: string[];
};

/**
 * One week, Monday to Sunday in the person's zone, against the plan.
 *
 * Archived applications and their activity are left out by hand — a binned
 * application is one the person decided not to count, the rule weekly.ts
 * already follows. `weekOf` is any instant in the week wanted; the default is
 * now. Read-only.
 */
export async function planWeek(
  userId: string,
  options?: { weekOf?: Date },
): Promise<PlanWeek> {
  const zone = await timeZoneOf(userId);
  const at = options?.weekOf ?? new Date();
  const start = startOfWeek(zone, at);
  const end = new Date(start.getTime() + 7 * 86_400_000);
  const window = { gte: start, lt: end };

  const [
    plan,
    sentRows,
    outreach,
    interviews,
    found,
    captured,
    dismissed,
    waiting,
    companies,
  ] = await Promise.all([
    getSearchPlan(userId),
    db.application.findMany({
      where: { userId, archivedAt: null, appliedAt: window },
      select: { roleTitle: true },
    }),
    db.activity.count({
      where: {
        userId,
        type: { in: [...OUTREACH_TYPES] },
        occurredAt: window,
        AND: [
          {
            OR: [
              { applicationId: null },
              { application: { archivedAt: null } },
            ],
          },
          { OR: [{ contactId: null }, { contact: { archivedAt: null } }] },
        ],
      },
    }),
    db.interview.count({
      where: { userId, scheduledAt: window, application: { archivedAt: null } },
    }),
    // FeedItem carries no archivedAt; it follows its company.
    db.feedItem.count({
      where: { userId, foundAt: window, company: { archivedAt: null } },
    }),
    db.feedItem.count({
      where: {
        userId,
        status: "CAPTURED",
        decidedAt: window,
        company: { archivedAt: null },
      },
    }),
    db.feedItem.count({
      where: {
        userId,
        status: "DISMISSED",
        decidedAt: window,
        company: { archivedAt: null },
      },
    }),
    db.feedItem.count({
      where: { userId, status: "NEW", company: { archivedAt: null } },
    }),
    db.company.findMany({
      where: { userId, archivedAt: null },
      select: {
        name: true,
        applications: {
          where: { archivedAt: null },
          select: { id: true },
          take: 1,
        },
      },
    }),
  ]);

  const onBoard = new Set(
    companies
      .filter((company) => company.applications.length > 0)
      .map((company) => company.name.toLowerCase()),
  );
  const untouchedCompanies = plan.companies.filter(
    (name) => !onBoard.has(name.toLowerCase()),
  );
  const titles = plan.titles.map((title) => ({
    title,
    sent: sentRows.filter(
      (row) => titleMatch(row.roleTitle, [title]).kind === "exact",
    ).length,
  }));

  const sent = { actual: sentRows.length, target: plan.weeklyApplications };
  const reached = { actual: outreach, target: plan.weeklyOutreach };
  const lines: string[] = [];
  if (!plan.exists) {
    lines.push(
      `No plan yet. This week: ${sent.actual} sent, ${reached.actual} people contacted, ${interviews} interviews. Setting titles and a weekly number gives this something to measure against.`,
    );
  } else {
    if (sent.target > 0) {
      lines.push(
        sent.actual >= sent.target
          ? `${sent.actual} applications sent against a plan of ${sent.target}. On plan.`
          : `${sent.actual} of ${sent.target} planned applications sent, ${sent.target - sent.actual} short.`,
      );
    } else {
      lines.push(
        `${sent.actual} applications sent. The plan sets no weekly number.`,
      );
    }
    if (reached.target > 0) {
      lines.push(
        reached.actual >= reached.target
          ? `${reached.actual} people contacted against ${reached.target} planned.`
          : `${reached.actual} of ${reached.target} planned people contacted. Outreach is usually what turns into interviews.`,
      );
    }
    const missed = titles
      .filter((row) => row.sent === 0)
      .map((row) => row.title);
    if (missed.length > 0 && titles.length > 1) {
      lines.push(
        `Nothing went to ${missed.map((title) => `"${title}"`).join(", ")} this week.`,
      );
    }
    if (found > 0 || waiting > 0) {
      lines.push(
        `The feed found ${found} roles this week; ${captured} went on the board and ${waiting} are still waiting for a look.`,
      );
    }
    if (untouchedCompanies.length > 0) {
      lines.push(
        `${untouchedCompanies.length === 1 ? "One target company has" : `${untouchedCompanies.length} target companies have`} nothing on the board: ${untouchedCompanies.slice(0, 5).join(", ")}.`,
      );
    }
  }

  return {
    weekOf: civilDay(start, zone),
    // weekdayIn is Monday-first and one-based: Friday 5, Saturday 6, Sunday 7.
    isRetroDay: weekdayIn(at, zone) >= 5,
    plan,
    sent,
    outreach: reached,
    interviews,
    feed: { found, captured, dismissed, waiting },
    titles,
    untouchedCompanies,
    lines,
  };
}
