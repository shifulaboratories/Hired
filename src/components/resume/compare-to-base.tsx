"use client";

import Link from "next/link";
import { useMemo } from "react";
import { GitCompareIcon, MinusIcon, PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { diffResumeDocs } from "@/lib/resume-diff";
import type { ResumeDoc } from "@/lib/resume-schema";
import { useT } from "@/components/locale";
import type { MessageKey } from "@/lib/i18n";
import { diffSummary } from "@/components/resume/diff-summary";

const SECTION_STATUS_KEY = {
  added: "resumes.compare.sectionAdded",
  removed: "resumes.compare.sectionRemoved",
} as const satisfies Record<"added" | "removed", MessageKey>;

const ITEM_STATUS_KEY = {
  added: "resumes.compare.itemAdded",
  removed: "resumes.compare.itemRemoved",
} as const satisfies Record<"added" | "removed", MessageKey>;

/**
 * The tailoring, made reviewable. Lives in the editor toolbar of any resume
 * with a recorded base, and computes the diff live from the document being
 * edited — no save, no fetch — so the button's own label answers "have I
 * actually changed anything yet?".
 */
export function CompareToBase({
  base,
  doc,
}: {
  base: { id: string; name: string; doc: ResumeDoc };
  doc: ResumeDoc;
}) {
  const diff = useMemo(() => diffResumeDocs(base.doc, doc), [base.doc, doc]);
  const t = useT();

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" className="text-muted-foreground hidden md:inline-flex">
          <GitCompareIcon className="size-3.5" />
          <span className="max-w-[14rem] truncate">
            {diff.identical ? t("resumes.compare.sameShort") : diffSummary(diff, t)}
          </span>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[80svh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("resumes.compare.title", { name: base.name })}</DialogTitle>
          <DialogDescription>
            {diff.identical
              ? t("resumes.compare.identical")
              : t("resumes.compare.intro")}
          </DialogDescription>
        </DialogHeader>

        {!diff.identical && (
          <div className="space-y-4 text-[13px]">
            {diff.headerChanged.length > 0 && (
              <div>
                <div className="font-medium">{t("resumes.compare.header")}</div>
                <p className="text-muted-foreground text-xs">
                  {t("resumes.compare.changed", { fields: diff.headerChanged.join(", ") })}
                </p>
              </div>
            )}

            {diff.sections.map((section, index) => (
              <div key={`${section.kind}-${section.heading}-${index}`}>
                <div className="flex items-baseline gap-2 font-medium">
                  {section.heading || section.kind}
                  {section.status !== "changed" && (
                    <span className="text-muted-foreground text-xs font-normal">
                      {t(SECTION_STATUS_KEY[section.status])}
                    </span>
                  )}
                  {section.detail && (
                    <span className="text-muted-foreground text-xs font-normal">
                      {section.detail}
                    </span>
                  )}
                </div>

                {section.textChanged && (
                  <p className="text-muted-foreground text-xs">{t("resumes.compare.textRewritten")}</p>
                )}

                {section.items.map((item) => (
                  <div key={item.label + item.status} className="mt-1.5">
                    <div className="text-xs font-medium">
                      {item.label}
                      {item.status !== "changed" && (
                        <span className="text-muted-foreground ml-1.5 font-normal">
                          {t(ITEM_STATUS_KEY[item.status])}
                        </span>
                      )}
                      {item.summaryChanged && (
                        <span className="text-muted-foreground ml-1.5 font-normal">
                          {t("resumes.compare.summaryEdited")}
                        </span>
                      )}
                    </div>
                    <ul className="mt-1 space-y-1">
                      {item.bulletsRemoved.map((bullet) => (
                        <li key={`r-${bullet}`} className="text-destructive flex gap-1.5 text-xs">
                          <MinusIcon className="mt-0.5 size-3 shrink-0" />
                          <span className="line-through decoration-[color:var(--destructive)]/40">
                            {bullet}
                          </span>
                        </li>
                      ))}
                      {item.bulletsAdded.map((bullet) => (
                        <li key={`a-${bullet}`} className="text-success flex gap-1.5 text-xs">
                          <PlusIcon className="mt-0.5 size-3 shrink-0" />
                          <span>{bullet}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}

        <Button asChild variant="outline" size="sm" className="w-fit">
          <Link href={`/resumes/${base.id}`}>{t("resumes.compare.openBase")}</Link>
        </Button>
      </DialogContent>
    </Dialog>
  );
}
