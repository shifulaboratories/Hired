/**
 * What a pasted block of text most likely is, so the box on Today can file it
 * in the right place.
 *
 * Pure and deterministic, with no imports, so tools/rules.test.mjs can pin it
 * and the browser can run it on every keystroke. It only ever PROPOSES a
 * destination: the box shows what it thinks the paste is and the person
 * confirms or picks another before anything is written, because a guess that
 * files a recruiter's email as a win in somebody's career history is worse
 * than asking.
 *
 * The order of the checks is the order of confidence. A bare link is
 * unambiguous. A resume and a posting are both long, and they are told apart
 * by the words each one cannot avoid using. A brag is a first-person sentence
 * about something done. Everything else is a line about the search, which the
 * quick log already reads against the pipeline.
 */

export type PasteKind = "link" | "posting" | "resume" | "email" | "brag" | "log";

export const PASTE_LABEL: Record<PasteKind, string> = {
  link: "A job link",
  posting: "A job posting",
  resume: "A resume",
  email: "An email about a job",
  brag: "Something you got done",
  log: "An update on a job",
};

const URL_ONLY = /^https?:\/\/[^\s]+$/i;

const POSTING_WORDS = [
  /\bresponsibilities\b/i,
  /\brequirements\b/i,
  /\bqualifications\b/i,
  /\bwhat you['’]ll do\b/i,
  /\bwhat we['’]re looking for\b/i,
  /\bwe['’]re looking for\b/i,
  /\babout the role\b/i,
  /\babout the team\b/i,
  /\byou will\b/i,
  /\bnice to have\b/i,
  /\bbenefits\b/i,
  /\bequal opportunity\b/i,
  /\bapply now\b/i,
  /\bcompensation\b/i,
];

const RESUME_HEADINGS = [
  /^\s*(work |professional )?experience\s*:?\s*$/im,
  /^\s*education\s*:?\s*$/im,
  /^\s*skills\s*:?\s*$/im,
  /^\s*(summary|profile)\s*:?\s*$/im,
  /^\s*certifications?\s*:?\s*$/im,
  /^\s*projects\s*:?\s*$/im,
];

/** "2019 – 2022", "Jan 2020 - Present", "03/2018 – 06/2021". */
const DATE_RANGE =
  /\b((jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+)?(\d{1,2}\/)?(19|20)\d{2}\s*[–—-]\s*(((jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+)?(\d{1,2}\/)?(19|20)\d{2}|present|current|now)\b/gi;

const EMAIL_HEADERS = /^(from|to|subject|date|sent|cc):\s/im;
const SALUTATION = /^(hi|hello|hey|dear|good (morning|afternoon))\b[^\n]{0,40},?\s*$/im;
const SIGN_OFF = /^(best|thanks|thank you|regards|kind regards|best regards|cheers|sincerely)[,!.]?\s*$/im;

const DONE_VERBS =
  "shipped|led|launched|built|closed|cut|grew|won|finished|delivered|saved|hired|ran|wrote|designed|created|reduced|increased|improved|landed|negotiated|automated|migrated|rolled out|redesigned|signed|presented|mentored|trained|fixed|organised|organized|managed|got";
const BRAG = new RegExp(
  `^\\s*((win|brag|done)\\s*:\\s*|(today|this week|yesterday|this month|last week),?\\s+)?(i|we)\\s+(just\\s+|finally\\s+)?(${DONE_VERBS})\\b`,
  "i",
);
const BRAG_PREFIX = /^\s*(win|brag)\s*:/i;

function count(text: string, patterns: RegExp[]) {
  return patterns.filter((pattern) => pattern.test(text)).length;
}

/** The URL when the whole paste is one link, otherwise null. */
export function pastedUrl(text: string): string | null {
  const trimmed = text.trim();
  return URL_ONLY.test(trimmed) ? trimmed : null;
}

export function classifyPaste(text: string): PasteKind {
  const trimmed = text.trim();
  if (!trimmed) return "log";
  if (URL_ONLY.test(trimmed)) return "link";

  const lines = trimmed.split(/\n/).filter((line) => line.trim()).length;
  const long = trimmed.length >= 400 || lines >= 8;

  if (long) {
    const ranges = trimmed.match(DATE_RANGE)?.length ?? 0;
    const headings = count(trimmed, RESUME_HEADINGS);
    const posting = count(trimmed, POSTING_WORDS);
    // A resume lists dated jobs under its own section headings. A posting
    // can mention "experience" and "education" in passing, but it almost
    // never carries two dated ranges.
    if ((headings >= 2 && ranges >= 1) || ranges >= 3) {
      if (!(posting >= 4 && ranges < 2)) return "resume";
    }
    if (posting >= 2) return "posting";
  }

  if (EMAIL_HEADERS.test(trimmed) || (SALUTATION.test(trimmed) && SIGN_OFF.test(trimmed))) {
    return "email";
  }

  if (BRAG_PREFIX.test(trimmed) || BRAG.test(trimmed)) return "brag";

  return "log";
}

/** Strips a leading "Win:" or "Brag:" so it does not land in the role's background. */
export function bragText(text: string) {
  return text.trim().replace(BRAG_PREFIX, "").trim();
}
