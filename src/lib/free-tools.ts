import { parseResumeText } from "@/lib/resume-parse";
import { lintResume, type LintFinding } from "@/lib/resume-lint";
import { matchKeywords, type KeywordMatch } from "@/lib/posting-terms";
import { readPdfText } from "@/lib/pdf-text";

/**
 * The free tools on hired.tools, as the app answers them.
 *
 * No account, no database, no userId: everything here is a pure function of
 * the text in the request, and nothing is kept — not the resume, not the
 * posting, not a log line with either in it. That is what makes it safe to
 * leave open. The route in front of it counts requests per address and
 * refuses past a small number; see src/app/api/free/[tool]/route.ts.
 *
 * They reuse the app's own rules rather than a lighter copy, so what the
 * checker tells a stranger is what the editor would tell a member.
 */

/** Characters accepted per field. A long resume is about 8,000. */
export const FREE_TOOL_MAX_CHARS = 30_000;

/** Bytes accepted for an uploaded PDF. A one-page resume is about 60 KB; a heavy one, 1 MB. */
export const FREE_TOOL_MAX_PDF_BYTES = 3 * 1024 * 1024;
/** Pages read from an uploaded PDF. Past this it is not a resume. */
export const FREE_TOOL_MAX_PDF_PAGES = 5;

export type ResumeCheck = {
  findings: LintFinding[];
  /** What the parser could read, which is roughly what a tracker reads. */
  read: {
    name: string;
    roles: { company: string; title: string; dates: string; bullets: number }[];
    skills: number;
    education: number;
  };
  /** Lines it could not place, the ones a tracker is likely to drop too. */
  unplaced: string[];
  warnings: string[];
  /**
   * Only when the resume arrived as a PDF: how its text came out, which is the
   * first thing a tracker does with it. "columns" and "empty" carry no reading
   * at all, because a tracker given that file reads the same mess or nothing.
   */
  pdf?: { pages: number; layout: "one column" | "columns" | "no text"; note: string };
};

export function checkResumeText(text: string): ResumeCheck {
  const parsed = parseResumeText(text.slice(0, FREE_TOOL_MAX_CHARS));
  const draft = parsed.draft;
  const roles = draft.roles ?? [];
  const summary = draft.profile?.summary ?? "";

  const findings = lintResume({
    sections: [
      ...(summary ? [{ id: "summary", kind: "summary", text: summary }] : []),
      {
        id: "experience",
        kind: "experience",
        experience: roles.map((role, index) => ({
          id: `role-${index}`,
          company: role.company,
          title: role.title,
          startDate: role.startDate,
          endDate: role.endDate,
          isCurrent: role.isCurrent,
          bullets: (role.bullets ?? []).map((bullet) => bullet.text),
        })),
      },
    ],
  });

  return {
    findings,
    read: {
      name: draft.profile?.fullName ?? "",
      roles: roles.map((role) => ({
        company: role.company,
        title: role.title,
        dates: [role.startDate, role.isCurrent ? "present" : role.endDate].filter(Boolean).join(" to "),
        bullets: role.bullets?.length ?? 0,
      })),
      skills: (draft.skillGroups ?? []).reduce((sum, group) => sum + (group.skills?.length ?? 0), 0),
      education: draft.education?.length ?? 0,
    },
    unplaced: parsed.unparsed.slice(0, 20),
    warnings: parsed.warnings,
  };
}

export type KeywordReport = {
  terms: KeywordMatch[];
  /** Share of the listed terms the resume carries, as a whole percent. */
  coverage: number;
};

export function keywordReport(posting: string, resume: string): KeywordReport {
  const terms = matchKeywords(posting.slice(0, FREE_TOOL_MAX_CHARS), resume.slice(0, FREE_TOOL_MAX_CHARS));
  const hit = terms.filter((term) => term.inResume).length;
  return { terms, coverage: terms.length ? Math.round((hit / terms.length) * 100) : 0 };
}

/**
 * The checker for a PDF: pull its text out the way a tracker does
 * (src/lib/pdf-text.ts, the read-back's own extraction), then check what came
 * out. Two columns and image-only pages are answers in themselves; a tracker
 * reading either gets interleaved lines or nothing, so there is nothing
 * further worth parsing. The bytes are read and dropped, like the text.
 */
export async function checkResumePdf(bytes: Uint8Array): Promise<ResumeCheck> {
  const reading = await readPdfText(bytes, { maxPages: FREE_TOOL_MAX_PDF_PAGES });
  const nothing: ResumeCheck = {
    findings: [],
    read: { name: "", roles: [], skills: 0, education: 0 },
    unplaced: [],
    warnings: [],
  };
  if (reading.kind === "empty") {
    return {
      ...nothing,
      pdf: {
        pages: 0,
        layout: "no text",
        note: "This PDF has no text in it, only images of text. A tracker reads it as blank. Export it again from the document you wrote it in, rather than scanning or printing to an image.",
      },
    };
  }
  if (reading.kind === "columns") {
    return {
      ...nothing,
      pdf: {
        pages: reading.pages,
        layout: "columns",
        note: `This is a two-column layout, split about ${reading.at}% of the way across. A tracker reads it line by line straight across the page, so a line of your job history comes out joined to a line of the sidebar. A one-column layout reads in order.`,
      },
    };
  }
  const check = checkResumeText(reading.text);
  return {
    ...check,
    pdf: {
      pages: reading.pages,
      layout: "one column",
      note: "The text came out in order, which is what a tracker needs first. Below is what it could make of it.",
    },
  };
}
