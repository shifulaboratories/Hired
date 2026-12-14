/**
 * What a reader would trip over in a resume, without needing a posting to
 * compare it to.
 *
 * check_resume_fit answers "does this fit THAT job". This answers the
 * question before it: numbers missing, bullets that open on "Responsible
 * for", a past job described in the present tense, a gap nobody explained,
 * a summary that runs to a paragraph, a page too many. Each finding says
 * where it is and what to do, in plain words.
 *
 * Pure and import-free — structural types rather than the zod schema — so the
 * editor runs it on every keystroke, tools/rules.test.mjs pins every rule, and
 * the MCP layer can report it without loading the browser bundle. It never
 * rewrites anything: the fix is the person's, because the fix is usually a
 * fact only they know (the number, the reason for the gap).
 */

export type LintSeverity = "warning" | "info";

export type LintFinding = {
  rule:
    | "no-numbers"
    | "weak-opener"
    | "tense-drift"
    | "date-gap"
    | "page-overflow"
    | "long-summary"
    | "long-bullet"
    | "missing-dates";
  severity: LintSeverity;
  message: string;
  /** Where it is, so the editor can point at it. */
  path: { sectionId?: string; itemId?: string; bullet?: number };
};

type LintExperience = {
  id?: string;
  company?: string;
  title?: string;
  startDate?: string;
  endDate?: string;
  isCurrent?: boolean;
  bullets?: string[];
};

export type LintDoc = {
  sections?: {
    id?: string;
    kind: string;
    visible?: boolean;
    text?: string;
    experience?: LintExperience[];
  }[];
};

const WEAK_OPENERS = [
  "responsible for",
  "worked on",
  "helped",
  "assisted",
  "duties included",
  "tasked with",
  "participated in",
  "involved in",
  "in charge of",
  "worked with",
];

/** Words that read as present tense at the start of a bullet. */
const PRESENT_ENDINGS = /^(?:[A-Z][a-z]+(?:s|es)|[A-Z][a-z]+ing)\b/;
/** Common bullet verbs that end in s but are not present tense, or nouns. */
const NOT_PRESENT = new Set([
  "Process",
  "Address",
  "Access",
  "Success",
  "Across",
  "Various",
  "Business",
  "Sales",
  "Analytics",
  "Operations",
  "Ops",
  "Status",
  "Series",
  "Thus",
  "Plus",
  "Bonus",
  "Campus",
  "Focus",
  "Canvas",
  "Bias",
  "Gas",
  "Nexus",
  "Its",
  "This",
  "His",
  "Was",
  "Has",
  "Is",
  "As",
  "Us",
  "Kubernetes",
  "Aws",
  "AWS",
  "Things",
  "Bring",
  "Spring",
  "String",
  "Thing",
  "During",
  "King",
  "Ring",
  "Morning",
  "Evening",
  "Marketing",
  "Engineering",
  "Accounting",
  "Pricing",
  "Funding",
  "Branding",
  "Consulting",
  "Manufacturing",
  "Publishing",
  "Licensing",
  "Ticketing",
  "Billing",
  "Shipping",
  "Staffing",
  "Sourcing",
  "Messaging",
  "Learning",
]);

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

/**
 * A resume date as a month count (year * 12 + month), or null. Takes
 * "2021-03", "2021-03-15", "03/2021", "Mar 2021", "March 2021" and "2021"
 * (a bare year counts as its January for a start and its December for an
 * end, which is the generous reading a gap check should make).
 */
export function monthIndex(value: string | undefined, end = false): number | null {
  if (!value) return null;
  const text = value.trim().toLowerCase();
  if (!text) return null;
  let match = text.match(/^(\d{4})-(\d{1,2})/);
  if (match) return Number(match[1]) * 12 + Number(match[2]);
  match = text.match(/^(\d{1,2})\/(\d{4})$/);
  if (match) return Number(match[2]) * 12 + Number(match[1]);
  match = text.match(/^([a-z]{3,9})\.?\s+(\d{4})$/);
  if (match && MONTHS[match[1].slice(0, match[1] === "sept" ? 4 : 3)]) {
    return Number(match[2]) * 12 + MONTHS[match[1].slice(0, 3)];
  }
  match = text.match(/^(\d{4})$/);
  if (match) return Number(match[1]) * 12 + (end ? 12 : 1);
  return null;
}

function words(text: string) {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function label(item: LintExperience) {
  const parts = [item.title?.trim(), item.company?.trim()].filter(Boolean);
  return parts.length === 2 ? `${parts[0]} at ${parts[1]}` : parts[0] || "a role";
}

export const SUMMARY_MAX_WORDS = 80;
export const BULLET_MAX_WORDS = 40;
/** Months between one job ending and the next starting before it reads as a gap. */
export const GAP_MONTHS = 6;

export function lintResume(doc: LintDoc, options: { pages?: number; now?: Date } = {}): LintFinding[] {
  const findings: LintFinding[] = [];
  const sections = (doc.sections ?? []).filter((section) => section.visible !== false);
  const now = options.now ?? new Date();
  const nowIndex = now.getUTCFullYear() * 12 + now.getUTCMonth() + 1;

  for (const section of sections) {
    if (section.kind === "summary" && section.text) {
      const count = words(section.text);
      if (count > SUMMARY_MAX_WORDS) {
        findings.push({
          rule: "long-summary",
          severity: "warning",
          message: `The summary runs ${count} words. Two or three lines (about ${SUMMARY_MAX_WORDS} words at most) get read; a paragraph gets skipped.`,
          path: { sectionId: section.id },
        });
      }
    }

    if (section.kind !== "experience") continue;
    const items = section.experience ?? [];

    for (const item of items) {
      const bullets = (item.bullets ?? []).map((bullet) => bullet.trim()).filter(Boolean);
      const where = label(item);

      if (!item.startDate?.trim() || (!item.endDate?.trim() && !item.isCurrent)) {
        findings.push({
          rule: "missing-dates",
          severity: "warning",
          message: `${where} is missing ${!item.startDate?.trim() ? "a start date" : "an end date"}. Readers look for dates first.`,
          path: { sectionId: section.id, itemId: item.id },
        });
      }

      if (bullets.length >= 2 && !bullets.some((bullet) => /\d/.test(bullet))) {
        findings.push({
          rule: "no-numbers",
          severity: "warning",
          message: `No numbers under ${where}. One real figure (how many, how much, how fast) makes the rest believable. Only add one you can stand behind.`,
          path: { sectionId: section.id, itemId: item.id },
        });
      }

      bullets.forEach((bullet, index) => {
        const lower = bullet.replace(/^[-•*]\s*/, "").toLowerCase();
        const weak = WEAK_OPENERS.find((opener) => lower.startsWith(opener));
        if (weak) {
          findings.push({
            rule: "weak-opener",
            severity: "warning",
            message: `"${bullet.slice(0, weak.length)}…" under ${where} says what the job was, not what you did. Start with the verb for what you did.`,
            path: { sectionId: section.id, itemId: item.id, bullet: index },
          });
        }

        const first = bullet.replace(/^[-•*]\s*/, "").split(/\s+/)[0]?.replace(/[^A-Za-z]/g, "") ?? "";
        if (!item.isCurrent && PRESENT_ENDINGS.test(first) && !NOT_PRESENT.has(first) && !/ss$/.test(first)) {
          findings.push({
            rule: "tense-drift",
            severity: "info",
            message: `"${first}" under ${where} reads as present tense, but the job has ended. Past tense for past roles.`,
            path: { sectionId: section.id, itemId: item.id, bullet: index },
          });
        }

        const count = words(bullet);
        if (count > BULLET_MAX_WORDS) {
          findings.push({
            rule: "long-bullet",
            severity: "info",
            message: `A bullet under ${where} runs ${count} words. Split it, or cut it to the result.`,
            path: { sectionId: section.id, itemId: item.id, bullet: index },
          });
        }
      });
    }

    // Gaps: sort by start, walk the latest end seen so far, so overlapping
    // jobs (a side gig beside a full-time role) do not read as a gap.
    const dated = items
      .map((item) => ({
        item,
        start: monthIndex(item.startDate),
        end: item.isCurrent ? nowIndex : monthIndex(item.endDate, true),
      }))
      .filter((row): row is { item: LintExperience; start: number; end: number } => row.start !== null && row.end !== null)
      .sort((a, b) => a.start - b.start);
    let latestEnd: number | null = null;
    let latestItem: LintExperience | null = null;
    for (const row of dated) {
      if (latestEnd !== null && latestItem && row.start - latestEnd > GAP_MONTHS) {
        const months = row.start - latestEnd - 1;
        findings.push({
          rule: "date-gap",
          severity: "info",
          message: `About ${months} months between ${label(latestItem)} and ${label(row.item)}. Fine to leave, but have a one-line answer ready, or add what you did then if it belongs here.`,
          path: { sectionId: section.id, itemId: row.item.id },
        });
      }
      if (latestEnd === null || row.end > latestEnd) {
        latestEnd = row.end;
        latestItem = row.item;
      }
    }
  }

  if (options.pages !== undefined && options.pages > 2) {
    findings.push({
      rule: "page-overflow",
      severity: "warning",
      message: `It runs to ${options.pages} pages. Two is the ceiling most readers give it; cut the oldest roles to a line each.`,
      path: {},
    });
  }

  return findings;
}
