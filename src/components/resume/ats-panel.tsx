"use client";

import { useState, useTransition } from "react";
import {
  LoaderCircleIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  ShieldQuestionIcon,
  TriangleAlertIcon,
  InfoIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { templateAtsSafe } from "@/lib/resume-templates";
import type { ReadbackResult } from "@/lib/resume-readback-run";
import { cn } from "@/lib/utils";
import { useT } from "@/components/locale";

/**
 * Will a tracking system read this? Live from the template, checked for real
 * on request.
 *
 * The badge's resting state is the template's own verdict, which costs nothing
 * and changes the moment the template does. "Read it back" renders the PDF on
 * the server, pulls the text out and parses it — the same call as
 * check_resume_fit's `readback`, so the screen and an assistant agree — and
 * the badge then shows that result until the document changes again.
 */
export function AtsPanel({
  resumeId,
  template,
  version,
  beforeRun,
}: {
  resumeId: string;
  template: string;
  /** Anything that changes when the document does; a stale result is dropped. */
  version: string;
  /** Flush the autosave, so the PDF is of what is on screen. */
  beforeRun: () => Promise<unknown> | void;
}) {
  const [result, setResult] = useState<{ version: string; data: ReadbackResult } | null>(null);
  const [pending, start] = useTransition();
  const t = useT();
  const fresh = result && result.version === version ? result.data : null;
  const safe = templateAtsSafe(template);

  const run = () =>
    start(async () => {
      await beforeRun();
      const response = await fetch(`/api/resumes/${resumeId}/readback`, { cache: "no-store" });
      const data = (await response.json()) as ReadbackResult;
      setResult({ version, data });
    });

  const read = fresh && fresh.available ? fresh : null;
  const tone = read
    ? read.clean
      ? read.issues.length === 0
        ? "good"
        : "warn"
      : "bad"
    : safe
      ? "neutral"
      : "warn";
  const Icon = tone === "good" ? ShieldCheckIcon : tone === "bad" ? ShieldAlertIcon : ShieldQuestionIcon;
  const label = read
    ? read.layout
      ? t("resumes.ats.unreadable")
      : t("resumes.ats.reads", { score: read.score })
    : safe
      ? t("resumes.ats.safe")
      : t("resumes.ats.check");

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className={cn(
            "gap-1.5",
            tone === "good" && "text-[var(--success)]",
            tone === "warn" && "text-[var(--warning)]",
            tone === "bad" && "text-destructive",
            tone === "neutral" && "text-muted-foreground",
          )}
        >
          <Icon /> <span className="hidden lg:inline">{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[24rem] p-0">
        <div className="border-b px-3 py-2.5">
          <p className="text-[13px] font-medium">{t("resumes.ats.title")}</p>
          <p className="text-muted-foreground text-[12px]">
            {safe ? t("resumes.ats.oneColumn") : t("resumes.ats.sideBySide")}{" "}
            {t("resumes.ats.readBackHint")}
          </p>
        </div>

        {fresh && !fresh.available && (
          <p className="text-muted-foreground px-3 py-3 text-[12.5px]">{fresh.message}</p>
        )}

        {read && (
          <div className="px-3 py-2.5">
            <p className="text-[12.5px]">{read.note}</p>
            {read.issues.length > 0 && (
              <ul className="mt-2 max-h-72 divide-y overflow-y-auto">
                {[...read.issues]
                  .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "DROPPED" ? -1 : 1))
                  .map((issue, index) => (
                    <li key={index} className="flex gap-2 py-1.5 text-[12.5px] leading-snug">
                      {issue.kind === "DROPPED" ? (
                        <TriangleAlertIcon className="text-destructive mt-0.5 size-3.5 shrink-0" />
                      ) : (
                        <InfoIcon className="mt-0.5 size-3.5 shrink-0 text-[var(--warning)]" />
                      )}
                      <span>
                        <span className="font-medium">{issue.where}.</span> {issue.message}
                      </span>
                    </li>
                  ))}
              </ul>
            )}
            {read.unplaced > 0 && (
              <p className="text-muted-foreground mt-2 text-[11.5px]">
                {t.n("resumes.ats.unplaced", read.unplaced)}
              </p>
            )}
          </div>
        )}

        <div className="border-t px-3 py-2">
          <Button size="sm" variant="outline" onClick={run} disabled={pending} className="w-full">
            {pending ? <LoaderCircleIcon className="animate-spin" /> : <ShieldCheckIcon />}
            {pending ? t("resumes.ats.running") : fresh ? t("resumes.ats.again") : t("resumes.ats.run")}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
