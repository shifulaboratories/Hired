import type { Translate } from "@/lib/i18n";
import type { ResumeDiff } from "@/lib/resume-diff";

/**
 * A diff's one-line summary in the screen's language: "+4 bullets · summary
 * edited". resume-diff.ts writes the same line in English for compare_resumes;
 * this reads the same counts, so the two say the same thing. Shared by the
 * editor's compare button and the resume grid's lineage line, one of which is
 * a server component, which is why it is not in compare-to-base.tsx.
 */
export function diffSummary(diff: ResumeDiff, t: Translate): string {
  if (diff.identical) return t("resumes.compare.same");
  const parts: string[] = [];
  if (diff.bulletsAdded) parts.push(t.n("resumes.compare.bulletsAdded", diff.bulletsAdded));
  if (diff.bulletsRemoved) parts.push(t.n("resumes.compare.bulletsRemoved", diff.bulletsRemoved));
  if (diff.sections.some((section) => section.kind === "summary" && section.textChanged)) {
    parts.push(t("resumes.compare.summaryEdited"));
  }
  const structural = diff.sections.filter(
    (section) => section.status !== "changed" || (section.kind !== "experience" && section.kind !== "summary"),
  ).length;
  if (structural) parts.push(t.n("resumes.compare.sectionsChanged", structural));
  if (diff.headerChanged.length) parts.push(t("resumes.compare.headerEdited"));
  return parts.join(" · ") || t("resumes.compare.minor");
}
