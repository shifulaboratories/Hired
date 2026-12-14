import type { ResumeDoc } from "@/lib/resume-schema";
import type { ParsedResume } from "@/lib/resume-parse";

/**
 * What an applicant tracking system will see, compared with what you wrote.
 *
 * An ATS does not look at the page. It pulls the text out of the PDF and runs
 * a parser over it, and whatever that parser cannot place is gone for the
 * recruiter's search. This app already owns a parser (resume-parse.ts, the one
 * import uses), so the honest check is to run the exported PDF back through it
 * and say, entry by entry, what came back and what did not.
 *
 * Our parser is not Workday's. It is a stricter-than-average stand-in, which is
 * the right side to err on: a field it can read, a commercial parser almost
 * always can; a field it drops is worth a look whatever reads it next. The
 * report says that in its own words rather than claiming to be any vendor.
 *
 * PURE. It takes the document, the extracted text and the parse of that text,
 * and imports only types, so tools/rules.test.mjs can pin it without pdfjs, a
 * browser or a database. The extraction and the render live in
 * resume-readback-run.ts.
 */

export type ReadbackIssue = {
  /** Where on the document, as the editor would address it: "Experience › Stripe". */
  where: string;
  /** DROPPED: not in the text at all. MISREAD: in the text, but parsed wrong. */
  kind: "DROPPED" | "MISREAD";
  message: string;
};

export type ReadbackReport = {
  /** True when nothing dropped. Misreads are worth fixing but are not losses. */
  clean: boolean;
  /** 0-100: the share of checked fields that came back intact. */
  score: number;
  checked: number;
  issues: ReadbackIssue[];
  /** What the parser itself complained about, verbatim. */
  parserWarnings: string[];
  /** Lines of text the parser could not put anywhere. */
  unplaced: number;
  /** Set when the text could not be read in order at all. */
  layout: "" | "columns" | "empty";
  note: string;
};

/** Lowercase, accents and punctuation folded, whitespace collapsed. */
export function foldText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[‐‑‒–—―]/g, "-")
    .replace(/[^\p{L}\p{N}@.+-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function contains(haystack: string, needle: string): boolean {
  const folded = foldText(needle);
  return folded.length === 0 || haystack.includes(folded);
}

/** Two names for the same employer: "Stripe" and "Stripe, Inc." agree. */
function sameName(a: string, b: string): boolean {
  const x = foldText(a).replace(/\b(inc|llc|ltd|corp|co|gmbh|plc)\b\.?/g, "").trim();
  const y = foldText(b).replace(/\b(inc|llc|ltd|corp|co|gmbh|plc)\b\.?/g, "").trim();
  return x.length > 0 && y.length > 0 && (x === y || x.includes(y) || y.includes(x));
}

/** The year in a date string, if it has one. Enough to tell a misread range. */
function yearOf(value: string): string {
  return value.match(/\b(19|20)\d{2}\b/)?.[0] ?? "";
}

const NOT_READ: Record<"columns" | "empty", string> = {
  columns:
    "The PDF's text comes out with two columns interleaved, a line of one beside a line of the other. Most tracking systems read it the same way. Switch to a one-column template.",
  empty:
    "The PDF has no text an ATS can pull out. It may be an image of a page. Export it again from the editor.",
};

/**
 * Compare a resume with what came back out of its PDF.
 *
 * `layout` is the verdict from resume-pdf-layout's readPdf: a document whose
 * text cannot be read in order fails as a whole, by name, before any field is
 * compared, because comparing fields in interleaved text would only produce a
 * long list of confusing drops.
 */
export function readBack(
  doc: ResumeDoc,
  text: string,
  parsed: Pick<ParsedResume, "draft" | "warnings" | "unparsed"> | null,
  layout: "" | "columns" | "empty" = "",
): ReadbackReport {
  if (layout) {
    return {
      clean: false,
      score: 0,
      checked: 0,
      issues: [],
      parserWarnings: [],
      unplaced: 0,
      layout,
      note: NOT_READ[layout],
    };
  }

  const hay = foldText(text);
  const issues: ReadbackIssue[] = [];
  let checked = 0;
  const check = (ok: boolean, issue: ReadbackIssue) => {
    checked += 1;
    if (!ok) issues.push(issue);
  };

  const header = doc.header;
  const profile = parsed?.draft.profile ?? {};
  if (header.name.trim()) {
    const inText = contains(hay, header.name);
    check(inText, {
      where: "Header › name",
      kind: "DROPPED",
      message: `"${header.name}" is not in the text at all.`,
    });
    if (inText) {
      check(!!profile.fullName && sameName(profile.fullName, header.name), {
        where: "Header › name",
        kind: "MISREAD",
        message: profile.fullName
          ? `Read the name as "${profile.fullName}". Keep the name alone on the first line.`
          : "The name is there but was not read as a name. Keep it alone on the first line.",
      });
    }
  }
  if (header.email.trim()) {
    check(!!profile.email && foldText(profile.email) === foldText(header.email), {
      where: "Header › email",
      kind: contains(hay, header.email) ? "MISREAD" : "DROPPED",
      message: contains(hay, header.email)
        ? "The email is in the text but was not read from the header. Keep it near the top, as plain text."
        : `"${header.email}" did not come out of the PDF. A link with the address hidden behind other words is the usual cause.`,
    });
  }
  if (header.phone.trim()) {
    const digits = (value: string) => value.replace(/\D/g, "");
    check(!!profile.phone && digits(profile.phone).endsWith(digits(header.phone).slice(-7)), {
      where: "Header › phone",
      kind: hay.replace(/\D/g, "").includes(digits(header.phone)) ? "MISREAD" : "DROPPED",
      message: "The phone number was not read from the header. Write it as digits with spaces or dashes.",
    });
  }

  const roles = parsed?.draft.roles ?? [];
  const schools = parsed?.draft.education ?? [];
  const skills = new Set(
    (parsed?.draft.skillGroups ?? []).flatMap((group) => (group.skills ?? []).map(foldText)),
  );

  for (const section of doc.sections) {
    if (!section.visible) continue;
    const label = section.heading.trim() || section.kind;

    if (section.kind === "experience") {
      for (const item of section.experience) {
        if (!item.company.trim() && !item.title.trim()) continue;
        const where = `${label} › ${item.company || item.title}`;
        const present = contains(hay, item.company) && contains(hay, item.title);
        if (!present) {
          check(false, {
            where,
            kind: "DROPPED",
            message: `${[item.title, item.company].filter(Boolean).join(" at ")} is missing from the text.`,
          });
          continue;
        }
        const match = roles.find(
          (role) => sameName(role.company, item.company) || sameName(role.title, item.company),
        );
        check(!!match, {
          where,
          kind: "MISREAD",
          message:
            "The job is in the text but was not read as a job. Put the title and the company on one line with the dates.",
        });
        if (!match) continue;
        // Swapped title and company is the commonest misread there is.
        if (item.title.trim()) {
          check(sameName(match.title, item.title), {
            where,
            kind: "MISREAD",
            message: `Read the title as "${match.title}" and the company as "${match.company}".`,
          });
        }
        const wantStart = yearOf(item.startDate);
        if (wantStart) {
          check(yearOf(match.startDate ?? "") === wantStart, {
            where,
            kind: "MISREAD",
            message: match.startDate
              ? `Read the start date as "${match.startDate}", not ${item.startDate}.`
              : `Could not read the dates (${item.startDate}). Write them as "Jan 2021 – Mar 2023".`,
          });
        }
      }
    }

    if (section.kind === "education") {
      for (const item of section.education) {
        if (!item.school.trim()) continue;
        const where = `${label} › ${item.school}`;
        if (!contains(hay, item.school)) {
          check(false, { where, kind: "DROPPED", message: `${item.school} is missing from the text.` });
          continue;
        }
        check(schools.some((school) => sameName(school.school, item.school)), {
          where,
          kind: "MISREAD",
          message: "The school is in the text but was not read as education.",
        });
      }
    }

    if (section.kind === "skills") {
      const listed = section.skills.flatMap((group) => group.skills).filter((skill) => skill.trim());
      if (listed.length === 0) continue;
      const missing = listed.filter((skill) => !contains(hay, skill));
      const unread = listed.filter(
        (skill) => contains(hay, skill) && !skills.has(foldText(skill)),
      );
      check(missing.length === 0, {
        where: label,
        kind: "DROPPED",
        message: `Missing from the text: ${missing.slice(0, 8).join(", ")}${missing.length > 8 ? "…" : ""}.`,
      });
      // A few unread skills is the parser being strict; most of them is the layout.
      check(unread.length <= Math.max(2, Math.floor(listed.length / 3)), {
        where: label,
        kind: "MISREAD",
        message: `${unread.length} of ${listed.length} skills are in the text but were not read as skills. A comma-separated line under a "Skills" heading reads best.`,
      });
    }

    if (section.kind === "projects") {
      for (const item of section.projects) {
        if (!item.name.trim()) continue;
        check(contains(hay, item.name), {
          where: `${label} › ${item.name}`,
          kind: "DROPPED",
          message: `${item.name} is missing from the text.`,
        });
      }
    }

    if (section.kind === "certifications") {
      for (const item of section.certifications) {
        if (!item.name.trim()) continue;
        check(contains(hay, item.name), {
          where: `${label} › ${item.name}`,
          kind: "DROPPED",
          message: `${item.name} is missing from the text.`,
        });
      }
    }
  }

  const dropped = issues.filter((issue) => issue.kind === "DROPPED").length;
  const score = checked === 0 ? 100 : Math.round(((checked - issues.length) / checked) * 100);
  return {
    clean: dropped === 0,
    score,
    checked,
    issues,
    parserWarnings: parsed?.warnings ?? [],
    unplaced: parsed?.unparsed.length ?? 0,
    layout: "",
    note:
      issues.length === 0
        ? "Everything checked came back out of the PDF where it belongs."
        : dropped > 0
          ? "Some of what you wrote did not come out of the PDF. A tracking system will not see it."
          : "Everything came out of the PDF, but some of it was read into the wrong field.",
  };
}
