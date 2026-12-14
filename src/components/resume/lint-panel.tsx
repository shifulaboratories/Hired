"use client";

import { useMemo } from "react";
import { CheckCircle2Icon, InfoIcon, LightbulbIcon, TriangleAlertIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { lintResume } from "@/lib/resume-lint";
import type { ResumeDoc } from "@/lib/resume-schema";
import { cn } from "@/lib/utils";

/**
 * What a reader would trip over, before there is any posting to check against.
 *
 * Sits beside the page count because both answer "is this ready to send".
 * The rules are src/lib/resume-lint.ts, pinned in tools/rules.test.mjs, and
 * they only point: every fix here is a fact only the person knows, so there is
 * no button that rewrites a bullet.
 */
export function LintPanel({ doc, pages }: { doc: ResumeDoc; pages: number }) {
  const findings = useMemo(() => lintResume(doc, { pages }), [doc, pages]);
  const warnings = findings.filter((finding) => finding.severity === "warning").length;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className={cn("gap-1.5", warnings > 0 ? "text-[var(--warning)]" : "text-muted-foreground")}
          aria-label={
            findings.length === 0
              ? "Nothing to fix in the writing"
              : `${findings.length} suggestion${findings.length === 1 ? "" : "s"} for the writing`
          }
        >
          {findings.length === 0 ? <CheckCircle2Icon /> : <LightbulbIcon />}
          {findings.length === 0 ? "Reads well" : `${findings.length} to look at`}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[22rem] p-0">
        <div className="border-b px-3 py-2.5">
          <p className="text-[13px] font-medium">Before you send it</p>
          <p className="text-muted-foreground text-[12px]">
            Checked without a posting: numbers, openers, tense, gaps and length. Only you know the fix.
          </p>
        </div>
        {findings.length === 0 ? (
          <p className="text-muted-foreground px-3 py-4 text-[13px]">
            Nothing stands out. Next, ask your assistant to check it against the posting you are sending it to.
          </p>
        ) : (
          <ul className="max-h-80 divide-y overflow-y-auto">
            {findings.map((finding, index) => (
              <li key={`${finding.rule}-${index}`} className="flex gap-2 px-3 py-2 text-[12.5px] leading-snug">
                {finding.severity === "warning" ? (
                  <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0 text-[var(--warning)]" />
                ) : (
                  <InfoIcon className="text-muted-foreground mt-0.5 size-3.5 shrink-0" />
                )}
                <span>{finding.message}</span>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
