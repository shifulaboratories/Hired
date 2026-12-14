/**
 * Matching a question on a form to an answer in the bank, and a posting URL to
 * one already on the board.
 *
 * Pure and import-free so tools/rules.test.mjs can pin it without a database:
 * the browser extension sends the labels it found on a page, and what comes
 * back decides what gets typed into somebody's application. A loose match here
 * is an answer to the wrong question sitting in a field the person may not
 * re-read, so the threshold is deliberately strict and an unmatched field is
 * left empty rather than guessed at.
 */

export type AnswerCandidate = {
  id: string;
  question: string;
  aliases: string[];
};

export type AnswerMatch = { id: string; score: number };

/** Below this, a field stays empty. Tuned on the cases in rules.test.mjs. */
export const MATCH_THRESHOLD = 0.6;

const STOPWORDS = new Set(
  (
    "a an and are as at be by can do does for from have how i if in is it its me my of on or " +
    "our please that the this to us was we what when where which who will with would you your " +
    "yours any there their they them currently current now future be been being describe tell " +
    "about provide list enter select briefly"
  ).split(" "),
);

/**
 * Words forms use interchangeably. Folded to one token before comparing, so
 * "Will you require visa sponsorship?" and "Do you need sponsorship?" share
 * their content words. Kept short: every entry is a way for two different
 * questions to look alike.
 */
const SYNONYMS: Record<string, string> = {
  visa: "sponsor",
  sponsorship: "sponsor",
  sponsored: "sponsor",
  sponsor: "sponsor",
  authorised: "authorized",
  authorized: "authorized",
  authorization: "authorized",
  authorisation: "authorized",
  eligible: "authorized",
  eligibility: "authorized",
  legally: "authorized",
  relocation: "relocate",
  relocating: "relocate",
  relocate: "relocate",
  move: "relocate",
  compensation: "salary",
  pay: "salary",
  salary: "salary",
  wage: "salary",
  expectations: "expect",
  expectation: "expect",
  expected: "expect",
  desired: "expect",
  notice: "start",
  availability: "start",
  available: "start",
  start: "start",
  earliest: "start",
  portfolio: "website",
  website: "website",
  site: "website",
  url: "website",
  remote: "remote",
  hybrid: "remote",
  onsite: "remote",
  office: "remote",
  hear: "hear",
  heard: "hear",
  learn: "hear",
  referred: "hear",
  pronoun: "pronoun",
  pronouns: "pronoun",
  years: "year",
  yrs: "year",
  experience: "experience",
  leaving: "leave",
  leave: "leave",
  left: "leave",
};

function stem(word: string): string {
  if (SYNONYMS[word]) return SYNONYMS[word];
  let out = word;
  if (out.length > 5 && out.endsWith("ing")) out = out.slice(0, -3);
  else if (out.length > 4 && out.endsWith("ies")) out = `${out.slice(0, -3)}y`;
  else if (out.length > 4 && out.endsWith("ed")) out = out.slice(0, -2);
  else if (out.length > 3 && out.endsWith("s") && !out.endsWith("ss")) out = out.slice(0, -1);
  return SYNONYMS[out] ?? out;
}

/** The content words of a question, folded. Exported for the tests. */
export function questionTokens(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((word) => word && !STOPWORDS.has(word));
  return [...new Set(words.map(stem))];
}

/**
 * Dice overlap of the folded content words: 1 for the same question, 0 for
 * nothing in common. Two one-word labels that differ score 0, which is the
 * point — "Name" must never pick up the answer to "Company name".
 */
export function questionSimilarity(a: string, b: string): number {
  const left = questionTokens(a);
  const right = questionTokens(b);
  if (left.length === 0 || right.length === 0) return 0;
  const rightSet = new Set(right);
  const shared = left.filter((token) => rightSet.has(token)).length;
  return (2 * shared) / (left.length + right.length);
}

/** The best answer for one question, or null when nothing clears the bar. */
export function bestAnswer(question: string, answers: AnswerCandidate[]): AnswerMatch | null {
  let best: AnswerMatch | null = null;
  for (const answer of answers) {
    for (const phrasing of [answer.question, ...answer.aliases]) {
      const score = questionSimilarity(question, phrasing);
      if (score >= MATCH_THRESHOLD && (!best || score > best.score)) best = { id: answer.id, score };
    }
  }
  return best ? { id: best.id, score: Math.round(best.score * 100) / 100 } : null;
}

/**
 * A posting URL reduced to what identifies the job, so the copy on the board
 * and the one in the address bar compare equal.
 *
 * Tracking parameters go; the few that ARE the job stay: LinkedIn's
 * currentJobId (a search page with a job open is that job), Indeed's jk and
 * vjk, Greenhouse's gh_jid on an employer-hosted board. Empty for anything
 * that is not an http(s) URL.
 */
export function jobUrlKey(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return "";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return "";
  const host = url.hostname.toLowerCase().replace(/^(www|[a-z]{2})\.(?=linkedin\.com$)/, "").replace(/^www\./, "");
  const path = url.pathname.replace(/\/+$/, "").toLowerCase();

  if (host === "linkedin.com") {
    const id = url.searchParams.get("currentJobId") ?? path.match(/\/jobs\/view\/(?:[^/]*?-)?(\d+)/)?.[1];
    if (id) return `linkedin.com/jobs/view/${id}`;
  }
  if (host.endsWith("indeed.com")) {
    const id = url.searchParams.get("jk") ?? url.searchParams.get("vjk");
    if (id) return `indeed.com/viewjob?jk=${id.toLowerCase()}`;
  }
  const ghJid = url.searchParams.get("gh_jid");
  if (ghJid) return `${host}${path}?gh_jid=${ghJid}`;
  return `${host}${path}`;
}
