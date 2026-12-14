/**
 * How well one role off a watched board fits the person's search plan and
 * what is on file in Me, as a number out of a hundred and the reasons for it.
 *
 * Pure, with no imports, so tools/rules.test.mjs can pin it and the sweep, the
 * Today card and list_job_feed all agree on a score. The caller hands in the
 * posting's ranked terms (posting-terms.ts) and the set of terms Me already
 * uses; this decides nothing about the database.
 *
 * It is a QUICK reading, on purpose. posting_keywords answers the same
 * question properly for one posting — full-text search over Me, stems and
 * transferables — at twenty-odd queries a posting. A sweep reading hundreds of
 * roles cannot pay that, so the feed compares exact terms against one
 * vocabulary built once per run, and says so in its reasons. Once a role is on
 * the board, posting_keywords is the answer to trust.
 *
 * The weights, out of 100: title 35, skills 40, location 15, pay 10. A target
 * company adds 5, capped at 100. Every component that has nothing to read
 * (no description, no range on the posting, no floor in the plan) scores a
 * neutral middle rather than zero, so a role is never sunk for what its
 * employer did not publish.
 */

export type PlanForScore = {
  titles: string[];
  locations: string[];
  companies: string[];
  /** A year's pay. Null when the plan sets none. */
  salaryFloor: number | null;
  /** "" when the floor names no currency, which then compares against any. */
  salaryCurrency: string;
};

export type RoleForScore = {
  title: string;
  location: string;
  workMode: string;
  company: string;
  /** Annualized, when the posting advertises a range. */
  salary: { annualMin: number; annualMax: number; currency: string } | null;
  /** The posting's terms, most-repeated first. Empty when there is no description. */
  terms: string[];
};

export type FeedScore = {
  score: number;
  reasons: string[];
  /** Posting terms Me already uses. */
  onFile: string[];
  /** Posting terms Me never mentions. A prompt to look, not a verdict. */
  missing: string[];
  belowFloor: boolean;
};

const ABBREVIATIONS: Record<string, string> = {
  sr: "senior",
  jr: "junior",
  mgr: "manager",
  eng: "engineer",
  engr: "engineer",
  dev: "developer",
  pm: "product manager",
  swe: "software engineer",
  vp: "vice president",
};

function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9+#]+/)
    .filter((word) => word.length >= 2)
    .flatMap((word) => (ABBREVIATIONS[word] ?? word).split(" "));
}

/**
 * "exact" when every word of one wanted title is in the role's title, in any
 * order — "product manager" finds "Senior Product Manager, Growth". "partial"
 * when at least half of one wanted title's words are. Words, not substrings, so
 * "engineer" never matches "engineering manager" by accident of spelling.
 */
export function titleMatch(
  title: string,
  wanted: string[],
): { kind: "exact" | "partial" | "none"; term: string } {
  const have = new Set(words(title));
  let partial = "";
  for (const term of wanted) {
    const want = words(term);
    if (want.length === 0) continue;
    const hits = want.filter((word) => have.has(word)).length;
    if (hits === want.length) return { kind: "exact", term };
    if (!partial && hits * 2 >= want.length && hits > 0) partial = term;
  }
  return partial
    ? { kind: "partial", term: partial }
    : { kind: "none", term: "" };
}

/** Any wanted place appears in the location or the work mode. "remote" matches either. */
export function locationMatch(
  location: string,
  workMode: string,
  wanted: string[],
): string {
  const hay = `${location} ${workMode}`.toLowerCase();
  for (const term of wanted) {
    const want = term.trim().toLowerCase();
    if (want && hay.includes(want)) return term;
  }
  return "";
}

/**
 * Whether a role belongs in the feed at all. A plan with no titles has no
 * opinion, and the caller falls back to the watch's own filters.
 */
export function matchesPlan(
  role: { title: string; location: string; workMode: string },
  plan: Pick<PlanForScore, "titles" | "locations">,
): boolean {
  if (plan.titles.length === 0) return false;
  if (titleMatch(role.title, plan.titles).kind !== "exact") return false;
  if (
    plan.locations.length > 0 &&
    !locationMatch(role.location, role.workMode, plan.locations)
  )
    return false;
  return true;
}

function money(value: number, currency: string): string {
  const symbol =
    currency === "USD"
      ? "$"
      : currency === "GBP"
        ? "£"
        : currency === "EUR"
          ? "€"
          : currency
            ? `${currency} `
            : "";
  return `${symbol}${value >= 1_000 ? `${Math.round(value / 1_000)}k` : value}`;
}

export function scoreRole(
  role: RoleForScore,
  plan: PlanForScore,
  meTerms: Set<string>,
): FeedScore {
  const reasons: string[] = [];
  let score = 0;

  // Title, 35.
  if (plan.titles.length === 0) {
    score += 15;
  } else {
    const match = titleMatch(role.title, plan.titles);
    if (match.kind === "exact") {
      score += 35;
      reasons.push(`Title matches "${match.term}"`);
    } else if (match.kind === "partial") {
      score += 15;
      reasons.push(`Title is close to "${match.term}"`);
    } else {
      reasons.push("Title is none of the ones in your plan");
    }
  }

  // Skills, 40.
  const onFile = role.terms.filter((term) => meTerms.has(term));
  const missing = role.terms.filter((term) => !meTerms.has(term));
  if (role.terms.length === 0) {
    score += 20;
    reasons.push("No description to read yet");
  } else {
    score += Math.round((40 * onFile.length) / role.terms.length);
    reasons.push(
      `${onFile.length} of the posting's top ${role.terms.length} terms are in Me`,
    );
  }

  // Location, 15.
  if (plan.locations.length === 0) {
    score += 10;
  } else {
    const place = locationMatch(role.location, role.workMode, plan.locations);
    if (place) {
      score += 15;
      reasons.push(`${place[0].toUpperCase()}${place.slice(1)}, as planned`);
    } else {
      reasons.push(
        `${role.location || "Location not given"}, which is not in your plan`,
      );
    }
  }

  // Pay, 10.
  let belowFloor = false;
  const comparable =
    role.salary !== null &&
    plan.salaryFloor !== null &&
    (!plan.salaryCurrency ||
      !role.salary.currency ||
      plan.salaryCurrency === role.salary.currency);
  if (role.salary && plan.salaryFloor !== null && comparable) {
    if (role.salary.annualMax >= plan.salaryFloor) {
      score += 10;
      reasons.push(
        `Pays up to ${money(role.salary.annualMax, role.salary.currency)}, at or above your ${money(plan.salaryFloor, plan.salaryCurrency || role.salary.currency)} floor`,
      );
    } else {
      belowFloor = true;
      reasons.push(
        `Below your floor: tops out at ${money(role.salary.annualMax, role.salary.currency)}`,
      );
    }
  } else {
    score += 5;
    if (role.salary)
      reasons.push(
        `Advertises ${money(role.salary.annualMin, role.salary.currency)}–${money(role.salary.annualMax, role.salary.currency)}`,
      );
  }

  // A target company, +5.
  const company = role.company.trim().toLowerCase();
  if (
    company &&
    plan.companies.some((name) => name.trim().toLowerCase() === company)
  ) {
    score += 5;
    reasons.push("One of your target companies");
  }

  return {
    score: Math.max(0, Math.min(100, score)),
    reasons,
    onFile,
    missing,
    belowFloor,
  };
}
