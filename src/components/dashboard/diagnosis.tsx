import Link from "next/link";
import { ArrowRightIcon } from "lucide-react";
import type { SearchDiagnosis } from "@/lib/data/pipeline";
import type { ResumeRow } from "@/lib/data/analytics";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { getT } from "@/lib/i18n-server";

/**
 * What is wrong, in a sentence.
 *
 * The rates are underneath rather than above on purpose. Six numbers with no
 * reading is what every job tracker already shows, and interpreting them is the
 * work — so the tool does that part and shows its working below.
 */
export async function DiagnosisCard({
  diagnosis,
  resumes,
}: {
  diagnosis: SearchDiagnosis;
  /**
   * resume_performance's rows — the one answer to "which resume is working".
   * The diagnosis used to carry its own per-resume block under a different
   * rule, and the two disagreed about the same documents.
   */
  resumes: ResumeRow[];
}) {
  const { steps, weakest, headline, detail, velocity, bySource, stalled } = diagnosis;
  const byResume = resumes.filter((row) => row.sent > 0).sort((a, b) => b.sent - a.sent);
  const busiest = Math.max(1, ...velocity.map((week) => week.count));
  const t = await getT();

  return (
    <Card>
      <CardContent className="space-y-4 px-5 py-4">
        <div>
          <div className="eyebrow mb-1.5">
            {t("today.diagnosis.working")}
          </div>
          <h2 className="text-[17px] leading-snug font-semibold tracking-tight">{headline}</h2>
          <p className="text-muted-foreground mt-1 max-w-2xl text-[13px] leading-relaxed">
            {detail}
          </p>
        </div>

        {/* Gated on the diagnosis's own rule, not on "anything reached at all".
            At one application this drew "Applied → Screening · 0 of 1 · 0%" with
            a full-width empty bar, directly under a headline saying it was too
            early to tell them anything — and on a phone the "0 of 1" column is
            hidden, so the only thing left was the 0%. Same threshold as the
            stat tile above it, read from the same flag. */}
        {diagnosis.confident && steps.some((step) => step.reached > 0) && (
          <div className="space-y-1">
            {steps.map((step) => {
              const isWeak = step.key === weakest;
              return (
                <div
                  key={step.key}
                  style={{ ["--tone" as string]: step.tone }}
                  className={cn(
                    "flex items-center gap-3 rounded-control px-2 py-1.5",
                    isWeak && "stage-chip",
                  )}
                >
                  {/* Three fixed columns plus gaps is 348px, which is wider
                      than a 360px phone has to give. The label takes the
                      remaining space below md instead of forcing the page
                      sideways; the counts wait for a screen with room. */}
                  <span className="text-muted-foreground min-w-0 flex-1 truncate text-[12.5px] md:w-48 md:flex-none">
                    {step.from} → {step.to}
                  </span>
                  <span className="nums text-faint hidden w-16 shrink-0 text-[12px] sm:block">
                    {t("today.diagnosis.ofReached", { advanced: step.advanced, reached: step.reached })}
                  </span>
                  <span
                    className={cn(
                      "nums w-10 shrink-0 text-right text-[12.5px]",
                      isWeak ? "font-semibold" : "text-muted-foreground",
                    )}
                  >
                    {step.rate === null ? "—" : `${step.rate}%`}
                  </span>
                  <span className="bg-inset relative hidden h-1.5 min-w-0 flex-1 overflow-hidden rounded-full sm:block">
                    <span
                      className="absolute inset-y-0 left-0 rounded-full"
                      style={{
                        width: `${step.rate ?? 0}%`,
                        background: step.tone,
                      }}
                    />
                  </span>
                  {/* A zero-day median means "moved the same day", which is
                      not a useful thing to print on every row. */}
                  <span className="nums text-faint hidden w-20 shrink-0 text-right text-[11.5px] lg:block">
                    {step.medianDays ? t("today.diagnosis.median", { days: step.medianDays }) : ""}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <div className="eyebrow mb-1.5">
              {t("today.diagnosis.sentByWeek")}
            </div>
            <div className="flex items-end gap-1.5">
              {velocity.map((week, index) => (
                <div key={week.weekStart} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                  <span className="nums text-faint text-[11px]">{week.count || ""}</span>
                  <span
                    className={cn(
                      "w-full rounded-t-[3px]",
                      index === velocity.length - 1 ? "bg-primary" : "bg-stage-muted",
                    )}
                    style={{
                      height: `${Math.max(2, (week.count / busiest) * 34)}px`,
                      background:
                        index === velocity.length - 1 ? "var(--primary)" : "var(--stage-2)",
                    }}
                  />
                </div>
              ))}
            </div>
            <div className="text-faint mt-1 text-[11px]">{t("today.diagnosis.sixWeeks")}</div>
          </div>

          {/* A resume with one application behind it was being given a response
              rate — 0% or 100%, either of them a verdict on nothing, next to
              its name. */}
          {diagnosis.confident && byResume.length > 0 && (
            <div>
              <div className="eyebrow mb-1.5">
                {t("today.diagnosis.byResume")}
              </div>
              <ul className="space-y-1">
                {byResume.slice(0, 3).map((resume) => (
                  <li key={resume.id} className="flex items-center gap-2">
                    <Link
                      href={`/resumes/${resume.id}`}
                      className="min-w-0 flex-1 truncate text-[12.5px] hover:underline"
                    >
                      {resume.name}
                    </Link>
                    <span className="nums text-faint shrink-0 text-[11.5px]">
                      {resume.responded}/{resume.sent}
                    </span>
                    <span className="nums w-10 shrink-0 text-right text-[12.5px] font-medium">
                      {resume.responseRate === null ? "—" : `${resume.responseRate}%`}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Where they came from, on the same gate and in the same shape as
              the resumes above. This is the one of the two that changes what
              somebody does on Saturday: a referral rate four times a job
              board's is an argument for spending the morning messaging people
              rather than filling in forms. */}
          {diagnosis.confident && bySource.length > 0 && (
            <div>
              <div className="eyebrow mb-1.5">{t("today.diagnosis.bySource")}</div>
              <ul className="space-y-1">
                {bySource.slice(0, 3).map((source) => (
                  <li key={source.id} className="flex items-center gap-2">
                    <span
                      aria-hidden
                      style={{ ["--tone" as string]: `var(--tag-${source.color})` }}
                      className="size-2 shrink-0 rounded-full bg-[var(--tone)]"
                    />
                    <span className="min-w-0 flex-1 truncate text-[12.5px]">{source.name}</span>
                    <span className="nums text-faint shrink-0 text-[11.5px]">
                      {source.responded}/{source.sent}
                    </span>
                    <span className="nums w-10 shrink-0 text-right text-[12.5px] font-medium">
                      {source.rate === null ? "—" : `${source.rate}%`}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {stalled.length > 0 && (
          <div className="border-t pt-3">
            <div className="flex items-center gap-2">
              <span className="text-[12.5px] font-medium">
                {t("today.diagnosis.goneQuiet", { count: stalled.length })}
              </span>
              <span className="text-faint text-[12px]">
                {t("today.diagnosis.quietFor", {
                  days:
                    stalled[0].days === stalled[stalled.length - 1].days
                      ? String(stalled[0].days)
                      : `${stalled[stalled.length - 1].days}–${stalled[0].days}`,
                })}
              </span>
              <Link
                href="/applications?view=list&f=overdue"
                className="text-muted-foreground hover:text-foreground ml-auto flex items-center gap-1 text-[12px] transition-colors"
              >
                {t("today.diagnosis.chase")} <ArrowRightIcon className="size-3" />
              </Link>
            </div>
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {stalled.slice(0, 6).map((row) => (
                <li key={row.id}>
                  <Link
                    href={`/applications/${row.id}`}
                    className="bg-inset shadow-hairline hover:bg-accent flex items-center gap-1.5 rounded-chip px-2 py-1 text-[12px] transition-colors"
                  >
                    <span className="truncate">{row.company}</span>
                    <span className="nums text-faint">{t("today.diagnosis.days", { days: row.days })}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
