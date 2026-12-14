/**
 * The pure rules behind "who do I know there". No database, no imports, so
 * tools/rules.test.mjs can pin them.
 *
 * Two questions, kept apart because they fail differently. "Is this the same
 * company" is string matching, and a false match puts a stranger forward as an
 * inside path — so the key is conservative: it drops case, punctuation and a
 * legal suffix, and nothing else. "Acme" and "Acme Corp" meet; "Acme" and
 * "Acme Health" do not, because they are often different employers.
 *
 * "How warm is this path" is an ordering, not a score anybody should quote.
 * A person who has already put their name behind you outranks one you have
 * merely emailed, who outranks one you are only connected to on LinkedIn.
 */

/** Legal suffixes that never distinguish one employer from another. */
const SUFFIXES = new Set([
  "inc",
  "incorporated",
  "llc",
  "ltd",
  "limited",
  "corp",
  "corporation",
  "co",
  "company",
  "gmbh",
  "plc",
  "ag",
  "sa",
  "bv",
  "pty",
  "llp",
]);

/**
 * "Acme, Inc." → "acme". Empty for an empty or punctuation-only name.
 *
 * NOT src/lib/company.ts `companyKey`, on purpose: that one also folds "Labs"
 * and "Technologies" away so it can SUGGEST a merge for a person to check.
 * This one decides, unattended, whether a stranger is put forward as a way
 * into an employer, so it errs the other way.
 */
export function networkKey(name: string): string {
  const words = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words[0] === "the" && words.length > 1) words.shift();
  while (words.length > 1 && SUFFIXES.has(words[words.length - 1]!)) words.pop();
  return words.join(" ");
}

export type PathKind = "referred" | "contact" | "connection";

export type PathFacts = {
  kind: "contact" | "connection";
  /** A referral on file from this person, at any status other than declined. */
  referred?: boolean;
  /** Days since anything was logged with them. Null when nothing ever was. */
  quietDays?: number | null;
  /** Tags on the contact, lower-cased. "ex-colleague" and "friend" read warm. */
  tags?: string[];
};

export type Warmth = "warm" | "known" | "cold";

const WARM_TAGS = ["ex-colleague", "colleague", "friend", "former manager", "mentor", "warm intro"];

/**
 * How warm one path is, and the sentence that says why.
 *
 * warm: they have referred you before, or you are on record as close, or you
 * talked in the last ninety days. known: a contact you have, gone quiet. cold:
 * a LinkedIn connection and nothing more — still a path, and usually a better
 * one than an application with no name on it.
 */
export function warmthOf(facts: PathFacts): { warmth: Warmth; why: string } {
  if (facts.kind === "connection") {
    return { warmth: "cold", why: "Connected on LinkedIn, nothing logged here." };
  }
  if (facts.referred) return { warmth: "warm", why: "Has put their name behind you before." };
  const tags = (facts.tags ?? []).map((tag) => tag.toLowerCase());
  const closeTag = tags.find((tag) => WARM_TAGS.includes(tag));
  if (closeTag) return { warmth: "warm", why: `Filed as ${closeTag}.` };
  if (facts.quietDays != null && facts.quietDays <= 90) {
    return {
      warmth: "warm",
      why: facts.quietDays === 0 ? "You were in touch today." : `In touch ${facts.quietDays} days ago.`,
    };
  }
  if (facts.quietDays != null) {
    return { warmth: "known", why: `A contact, quiet for ${facts.quietDays} days.` };
  }
  return { warmth: "known", why: "A contact, nothing logged with them yet." };
}

const ORDER: Record<Warmth, number> = { warm: 0, known: 1, cold: 2 };

/** Warmest first; ties broken by most recently in touch, then by name. */
export function rankPaths<T extends { warmth: Warmth; quietDays: number | null; name: string }>(
  paths: T[],
): T[] {
  return [...paths].sort((a, b) => {
    const byWarmth = ORDER[a.warmth] - ORDER[b.warmth];
    if (byWarmth !== 0) return byWarmth;
    const aq = a.quietDays ?? Number.POSITIVE_INFINITY;
    const bq = b.quietDays ?? Number.POSITIVE_INFINITY;
    if (aq !== bq) return aq - bq;
    return a.name.localeCompare(b.name);
  });
}
