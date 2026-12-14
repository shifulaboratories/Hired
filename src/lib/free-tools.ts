import { parseResumeText } from "@/lib/resume-parse";
import { lintResume, type LintFinding } from "@/lib/resume-lint";
import { matchKeywords, type KeywordMatch } from "@/lib/posting-terms";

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
