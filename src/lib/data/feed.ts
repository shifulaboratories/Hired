import type { BoardProvider, FeedItem, FeedStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { planAllows } from "@/lib/data/plan";
import { FEATURE_REFUSAL } from "@/lib/plan";
import * as pipeline from "@/lib/data/pipeline";
import {
  getSearchPlan,
  planForScore,
  type PlanView,
} from "@/lib/data/search-plan";
import { resumeEvidence } from "@/lib/background";
import { rankedTerms, termsIn } from "@/lib/posting-terms";
import { matchesPlan, scoreRole } from "@/lib/feed-score";
import { parseSalary } from "@/lib/salary";

/**
 * The matched jobs feed: roles off the boards a person watches that fit their
 * search plan, scored against the plan and against Me, kept as rows so a
 * dismissal sticks and Today can list the best few without reading a board.
 *
 * How it fills: every time a watched board is read — by the sweep, by
 * check_company_board, or the first time watch_company_board looks — the roles
 * that match the plan's titles and places (or, with no plan, the watch's own
 * title filter) and are not already rows become rows here. Up to fifteen a
 * board a run, newest first. Unlike the watch's proposals, the FIRST look
 * fills the feed too: a feed that is empty for a week after you set it up is
 * a feed nobody comes back to.
 *
 * How it empties: nothing here writes to the pipeline unasked. `triage` is the
 * only way a row becomes an application, and only with action "capture", which
 * goes through createApplicationIfNew like an accepted proposal does — so a
 * role already on the board is linked rather than duplicated.
 *
 * Feed rows carry no archivedAt. They follow their company, so EVERY read here
 * spells `company: { archivedAt: null }` by hand — there are five, and each
 * says so.
 */

/** Most new rows one board can add in one run. */
const MAX_NEW_PER_BOARD = 15;
/** Greenhouse's index has no descriptions; one per new row, a quarter second apart. */
const MAX_DESCRIBED_PER_BOARD = 15;
/** Kept with each row: enough to read and to capture from. */
const MAX_DESCRIPTION = 6_000;
/** Posting terms the score compares against Me. */
const TERMS_PER_ROLE = 20;

export const FEED_STATUSES = ["NEW", "SAVED", "DISMISSED", "CAPTURED"] as const;

// ---------------------------------------------------------------------------
// What Me already says
// ---------------------------------------------------------------------------

/**
 * Every term Me uses, as one set: role titles, the evidence in role
 * backgrounds (never the Rules or Caveats sections, which are not things they
 * did), highlights and their tags, projects, the profile's headline and
 * summary, and the spellings transferables say they reach.
 *
 * Built once per board read. Exact terms, so it misses what search_me's stems
 * would catch — the score's reasons say "terms", and posting_keywords is the
 * full answer once a role is on the board.
 */
export async function meVocabulary(userId: string): Promise<Set<string>> {
  const [profile, roles, highlights, projects, transferables] =
    await Promise.all([
      db.profile.findUnique({
        where: { userId },
        select: { headline: true, summary: true },
      }),
      db.role.findMany({
        where: { userId },
        select: { title: true, summary: true, background: true, tags: true },
      }),
      db.highlight.findMany({
        where: { userId, archived: false },
        select: { text: true, impact: true, tags: true },
      }),
      db.project.findMany({
        where: { userId },
        select: { name: true, description: true, tags: true },
      }),
      db.transferableSkill.findMany({
        where: { userId },
        select: { have: true, covers: true },
      }),
    ]);
  const parts: string[] = [profile?.headline ?? "", profile?.summary ?? ""];
  for (const role of roles) {
    parts.push(
      role.title,
      role.summary,
      resumeEvidence(role.background),
      role.tags.join(", "),
    );
  }
  for (const row of highlights)
    parts.push(row.text, row.impact, row.tags.join(", "));
  for (const row of projects)
    parts.push(row.name, row.description, row.tags.join(", "));
  for (const row of transferables) parts.push(row.have, row.covers.join(", "));
  return termsIn(parts.join("\n"));
}

// ---------------------------------------------------------------------------
// Filling it
// ---------------------------------------------------------------------------

export type FeedRole = {
  externalId: string;
  title: string;
  url: string;
  location: string;
  workMode: string;
  salaryRange: string;
  postedAt: Date | null;
  description: string;
};

export type FeedWatch = {
  id: string;
  companyId: string;
  provider: BoardProvider;
  company: { name: string };
};

/**
 * One board's roles into the feed. Called by watch.ts after every read.
 *
 * `fallback` is the watch's own filter, used when the plan names no titles —
 * and when the watch has no title filter either, nothing is added, because a
 * six-hundred-role board with no filter is not a feed. `describe` fetches a
 * Greenhouse description and owns its own politeness delay.
 */
export async function recordFromBoard(
  userId: string,
  watch: FeedWatch,
  roles: FeedRole[],
  options: {
    fallback: ((role: FeedRole) => boolean) | null;
    describe?: (externalId: string) => Promise<string>;
  },
): Promise<{ added: number }> {
  // With plan limits on, a free account's watches still propose; the feed waits.
  if (!(await planAllows(userId, "jobsFeed"))) return { added: 0 };
  const plan = await getSearchPlan(userId);
  const belongs = (role: FeedRole) =>
    plan.titles.length > 0
      ? matchesPlan(role, plan)
      : options.fallback
        ? options.fallback(role)
        : false;

  const matching = roles.filter((role) => role.externalId && belongs(role));
  if (matching.length === 0) return { added: 0 };

  const known = new Set(
    (
      await db.feedItem.findMany({
        where: {
          userId,
          provider: watch.provider,
          externalId: { in: matching.map((role) => role.externalId) },
        },
        select: { externalId: true },
      })
    ).map((row) => row.externalId),
  );
  const fresh = matching
    .filter((role) => !known.has(role.externalId))
    .sort((a, b) => (b.postedAt?.getTime() ?? 0) - (a.postedAt?.getTime() ?? 0))
    .slice(0, MAX_NEW_PER_BOARD);
  if (fresh.length === 0) return { added: 0 };

  if (options.describe) {
    let described = 0;
    for (const role of fresh) {
      if (role.description || described >= MAX_DESCRIBED_PER_BOARD) continue;
      role.description = await options.describe(role.externalId);
      described += 1;
    }
  }

  const [meTerms, onBoard] = await Promise.all([
    meVocabulary(userId),
    // Already on the board, by URL: such a role arrives captured and linked
    // rather than offered as if it were new. Archive filter spelled by hand.
    db.application.findMany({
      where: {
        userId,
        archivedAt: null,
        jobUrl: { in: fresh.map((role) => role.url).filter(Boolean) },
      },
      select: { id: true, jobUrl: true },
    }),
  ]);
  const applicationByUrl = new Map(onBoard.map((row) => [row.jobUrl, row.id]));
  const scorePlan = planForScore(plan);

  const rows = fresh.map((role) => {
    const salary =
      parseSalary(role.salaryRange) ??
      parseSalary(salaryLineIn(role.description));
    const scored = scoreRole(
      {
        title: role.title,
        location: role.location,
        workMode: role.workMode,
        company: watch.company.name,
        salary,
        terms: role.description
          ? rankedTerms(role.description, TERMS_PER_ROLE)
          : [],
      },
      scorePlan,
      meTerms,
    );
    const applicationId = role.url ? applicationByUrl.get(role.url) : undefined;
    return {
      userId,
      companyId: watch.companyId,
      watchId: watch.id,
      provider: watch.provider,
      externalId: role.externalId,
      title: role.title.slice(0, 300),
      url: role.url,
      location: role.location,
      workMode: role.workMode,
      salaryRange:
        role.salaryRange ||
        (salary ? salaryLineIn(role.description).slice(0, 200) : ""),
      salaryMin: salary?.annualMin ?? null,
      salaryMax: salary?.annualMax ?? null,
      salaryCurrency: salary?.currency ?? "",
      postedAt: role.postedAt,
      description: role.description.slice(0, MAX_DESCRIPTION),
      score: scored.score,
      reasons: scored.reasons,
      onFile: scored.onFile,
      missing: scored.missing,
      belowFloor: scored.belowFloor,
      ...(applicationId
        ? { status: "CAPTURED" as const, applicationId, decidedAt: new Date() }
        : {}),
    };
  });

  const created = await db.feedItem.createMany({
    data: rows,
    skipDuplicates: true,
  });
  return { added: created.count };
}

/**
 * The sentence in a description where a pay range is, if one is. Greenhouse
 * and Ashby put the range in the body ("The base salary range for this role is
 * $180,000–$220,000"), never in a field.
 */
export function salaryLineIn(description: string): string {
  const money = /[$£€]\s?\d|\b(USD|GBP|EUR|CAD)\b\s?\d/;
  const payWord = /salary|pay|compensation|range|base|wage|rate/i;
  const pieces = description.split(/(?<=[.!?])\s+|\n+/).map((piece) => piece.trim()).filter(Boolean);
  for (let at = 0; at < pieces.length; at += 1) {
    if (!money.test(pieces[at])) continue;
    // Greenhouse's pay block puts the label and the figures on separate
    // lines: "Annual Salary:" then "$300,000—$405,000 USD".
    if (payWord.test(pieces[at])) return pieces[at].slice(0, 300);
    if (at > 0 && payWord.test(pieces[at - 1])) return `${pieces[at - 1]} ${pieces[at]}`.slice(0, 300);
  }
  return "";
}

// ---------------------------------------------------------------------------
// Reading it
// ---------------------------------------------------------------------------

export type FeedView = Omit<FeedItem, "userId" | "description"> & {
  company: string;
  /** The first few hundred characters, for a card. get_feed_item is not a tool; capture reads the rest. */
  excerpt: string;
};

function toView(row: FeedItem & { company: { name: string } }): FeedView {
  const { userId: _user, description, company, ...rest } = row;
  return { ...rest, company: company.name, excerpt: description.slice(0, 400) };
}

export type FeedList = {
  items: FeedView[];
  /** How many match the filter in all, before `limit`. */
  total: number;
  plan: { exists: boolean; titles: string[] };
  boards: number;
  note: string;
};

/**
 * The feed, best first. By default the NEW rows found in the last week, which
 * is the daily list; `status` and `days` widen it.
 */
export async function listFeed(
  userId: string,
  options?: {
    status?: FeedStatus | "ALL";
    days?: number;
    limit?: number;
    minScore?: number;
  },
): Promise<FeedList> {
  const status = options?.status ?? "NEW";
  const days = Math.min(Math.max(options?.days ?? 7, 1), 365);
  const limit = Math.min(Math.max(options?.limit ?? 10, 1), 100);
  const where = {
    userId,
    // ARCHIVE FILTER 1 of 5.
    company: { archivedAt: null },
    ...(status === "ALL" ? {} : { status }),
    ...(status === "NEW" || status === "ALL"
      ? { foundAt: { gte: new Date(Date.now() - days * 86_400_000) } }
      : {}),
    ...(options?.minScore ? { score: { gte: options.minScore } } : {}),
  };
  const [rows, total, plan, boards, allowed] = await Promise.all([
    db.feedItem.findMany({
      where,
      include: { company: { select: { name: true } } },
      orderBy: [
        { score: "desc" },
        { postedAt: { sort: "desc", nulls: "last" } },
        { foundAt: "desc" },
      ],
      take: limit,
    }),
    db.feedItem.count({ where }),
    getSearchPlan(userId),
    db.companyWatch.count({
      where: { userId, enabled: true, company: { archivedAt: null } },
    }),
    planAllows(userId, "jobsFeed"),
  ]);
  return {
    items: rows.map(toView),
    total,
    plan: { exists: plan.exists, titles: plan.titles },
    boards,
    note: allowed ? feedNote(plan, boards, total) : FEATURE_REFUSAL.jobsFeed,
  };
}

function feedNote(plan: PlanView, boards: number, total: number): string {
  if (boards === 0) {
    return "No boards are watched, so the feed has nowhere to look. watch_company_board follows a company's Greenhouse, Lever or Ashby board; each one feeds this list.";
  }
  if (plan.titles.length === 0) {
    return "There is no search plan with titles, so only each watch's own title filter decides what lands here. set_search_plan with the titles they want makes this a matched feed.";
  }
  if (total === 0) {
    return "Nothing new matches the plan on the boards they watch. Widening the plan's titles or places, or watching more boards, are the two levers.";
  }
  return "Scores are a quick reading of exact terms against Me. Before tailoring for one, capture it and run posting_keywords.";
}

/** NEW rows found since a moment, best first, for the digest. */
export async function newSince(userId: string, since: Date, limit = 5) {
  const rows = await db.feedItem.findMany({
    // ARCHIVE FILTER 2 of 5.
    where: {
      userId,
      status: "NEW",
      foundAt: { gte: since },
      company: { archivedAt: null },
    },
    include: { company: { select: { name: true } } },
    orderBy: [{ score: "desc" }, { foundAt: "desc" }],
    take: limit,
  });
  return rows.map(toView);
}

// ---------------------------------------------------------------------------
// Acting on it
// ---------------------------------------------------------------------------

export type TriageAction = "save" | "dismiss" | "restore" | "capture";

export type TriageResult = {
  changed: { id: string; status: FeedStatus; applicationId: string | null }[];
  /** Captured roles that were already on the board, linked rather than duplicated. */
  linked: { id: string; applicationId: string }[];
  missing: string[];
};

/**
 * Save, dismiss, restore or capture feed rows. Capture puts the role on the
 * board as a wishlist application with the posting already read, through
 * createApplicationIfNew, so one already there is linked instead.
 */
export async function triage(
  userId: string,
  ids: string[],
  action: TriageAction,
): Promise<TriageResult> {
  const wanted = [...new Set(ids)].slice(0, 50);
  if (wanted.length === 0)
    throw new Error("Pass at least one feed item id, from list_job_feed.");
  const rows = await db.feedItem.findMany({
    // ARCHIVE FILTER 3 of 5.
    where: { userId, id: { in: wanted }, company: { archivedAt: null } },
    include: { company: { select: { name: true } } },
  });
  const result: TriageResult = {
    changed: [],
    linked: [],
    missing: wanted.filter((id) => !rows.some((row) => row.id === id)),
  };

  for (const row of rows) {
    if (action === "capture") {
      if (row.status === "CAPTURED" && row.applicationId) {
        result.linked.push({ id: row.id, applicationId: row.applicationId });
        continue;
      }
      const made = await pipeline.createApplicationIfNew(userId, {
        company: row.company.name,
        roleTitle: row.title,
        jobUrl: row.url,
        jobDescription: row.description,
        location: row.location,
        workMode: row.workMode,
        salaryRange: row.salaryRange,
        sources: ["Jobs feed"],
      });
      const applicationId = made.created
        ? made.application.id
        : made.existingId;
      await db.feedItem.update({
        where: { id: row.id },
        data: { status: "CAPTURED", applicationId, decidedAt: new Date() },
      });
      if (made.created)
        result.changed.push({ id: row.id, status: "CAPTURED", applicationId });
      else result.linked.push({ id: row.id, applicationId });
      continue;
    }
    const status: FeedStatus =
      action === "save" ? "SAVED" : action === "dismiss" ? "DISMISSED" : "NEW";
    // A captured row stays captured: the application is the record now, and
    // dismissing the feed row would not take it off the board.
    if (row.status === "CAPTURED") continue;
    await db.feedItem.update({
      where: { id: row.id },
      data: { status, decidedAt: action === "restore" ? null : new Date() },
    });
    result.changed.push({ id: row.id, status, applicationId: null });
  }
  return result;
}

/**
 * Re-score what is still waiting after the plan or Me changes, so a new floor
 * or a new title moves the list rather than waiting for new roles. NEW and
 * SAVED only; a decision already made is not revisited.
 */
export async function rescore(userId: string): Promise<{ rescored: number }> {
  const [plan, meTerms, rows] = await Promise.all([
    getSearchPlan(userId),
    meVocabulary(userId),
    db.feedItem.findMany({
      // ARCHIVE FILTER 4 of 5.
      where: {
        userId,
        status: { in: ["NEW", "SAVED"] },
        company: { archivedAt: null },
      },
      include: { company: { select: { name: true } } },
      take: 500,
    }),
  ]);
  const scorePlan = planForScore(plan);
  for (const row of rows) {
    const scored = scoreRole(
      {
        title: row.title,
        location: row.location,
        workMode: row.workMode,
        company: row.company.name,
        salary:
          row.salaryMin !== null && row.salaryMax !== null
            ? {
                annualMin: row.salaryMin,
                annualMax: row.salaryMax,
                currency: row.salaryCurrency,
              }
            : null,
        terms: row.description
          ? rankedTerms(row.description, TERMS_PER_ROLE)
          : [],
      },
      scorePlan,
      meTerms,
    );
    await db.feedItem.update({
      where: { id: row.id },
      data: {
        score: scored.score,
        reasons: scored.reasons,
        onFile: scored.onFile,
        missing: scored.missing,
        belowFloor: scored.belowFloor,
      },
    });
  }
  return { rescored: rows.length };
}

/** Advertised ranges the feed has seen, for the salary picture. */
export async function feedRanges(userId: string) {
  return db.feedItem.findMany({
    // ARCHIVE FILTER 5 of 5.
    where: { userId, salaryMax: { not: null }, company: { archivedAt: null } },
    select: {
      title: true,
      location: true,
      workMode: true,
      salaryMin: true,
      salaryMax: true,
      salaryCurrency: true,
      company: { select: { name: true } },
    },
    orderBy: { foundAt: "desc" },
    take: 2_000,
  });
}
