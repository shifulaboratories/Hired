import Link from "next/link";
import { BriefcaseBusinessIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { careerMode } from "@/lib/data/career";
import { VoiceDump } from "@/components/career/voice-dump";
import { AskButton, StartPlanButton } from "@/components/career/career-actions";
import { parseCivilDay } from "@/lib/time";
import { getT } from "@/lib/i18n-server";
import { INTL_TAG } from "@/lib/i18n";

/**
 * Career mode on Today: the job they got, once the search is over.
 *
 * A self-contained server component — it reads its own data and renders
 * nothing when there is no current role and no accepted job — so Today mounts
 * it with one line and pays one read for it. Everything on it is reachable by
 * tool: career_mode, append_role_background, and the log_my_week and
 * review_packet workflows the two ask-buttons say out loud.
 */
export async function CareerCard({ userId }: { userId: string }) {
  const [mode, t] = await Promise.all([careerMode(userId), getT()]);
  if (!mode.on) return null;
  /** "Sep 8" from a bare "2026-09-08", in the reader's language. */
  const shortDay = (value: string) => {
    const civil = parseCivilDay(value);
    if (!civil) return "";
    return new Date(Date.UTC(civil.year, civil.month - 1, civil.day)).toLocaleDateString(INTL_TAG[t.locale], {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  };

  if (!mode.role && mode.needsRole) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-[14px]">
            <BriefcaseBusinessIcon className="size-4" />
            {t("me.career.congrats", { company: mode.needsRole.company })}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-[13px]">
          <p className="text-muted-foreground">
            {t("me.career.addBody", { title: mode.needsRole.roleTitle, company: mode.needsRole.company })}
          </p>
          <div className="flex flex-wrap gap-2">
            <AskButton
              label={t("me.career.addForMe")}
              say={t("me.career.addSay", { title: mode.needsRole.roleTitle, company: mode.needsRole.company })}
            />
            <Link href="/me" className="text-primary self-center text-[12.5px] hover:underline">
              {t("me.career.openMe")}
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  const role = mode.role!;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2 text-[14px]">
          <span className="flex items-center gap-2">
            <BriefcaseBusinessIcon className="size-4" />
            <Link href={`/me/${role.id}`} className="hover:underline">
              {t("me.career.titleAt", { title: role.title, company: role.company })}
            </Link>
          </span>
          <span className="text-faint text-[12px] font-normal">
            {mode.day != null && mode.day <= 90 ? `${t("me.career.day", { day: mode.day })} · ` : ""}
            {mode.phaseLabel}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-[13px]">
        <p className="text-muted-foreground">{mode.nextStep}</p>

        <VoiceDump role={{ id: role.id, title: role.title, company: role.company }} />

        <dl className="grid grid-cols-3 gap-3 text-[12px]">
          <div>
            <dt className="text-faint">{t("me.career.lastLogged")}</dt>
            <dd>
              {mode.wins.lastLoggedDaysAgo == null
                ? t("me.career.never")
                : mode.wins.lastLoggedDaysAgo === 0
                  ? t("date.today")
                  : t.n("me.career.daysAgo", mode.wins.lastLoggedDaysAgo)}
            </dd>
          </div>
          <div>
            <dt className="text-faint">{t("me.career.oneOnOnes")}</dt>
            <dd>
              {mode.oneOnOnes.count === 0
                ? t("me.career.noneYet")
                : t("me.career.oneOnOnesLast", { count: mode.oneOnOnes.count, date: shortDay(mode.oneOnOnes.last!.on) })}
            </dd>
          </div>
          <div>
            <dt className="text-faint">{t("me.career.plan")}</dt>
            <dd>
              {mode.plan.started ? (
                <Link href="/tasks" className="hover:underline">
                  {t("me.career.planDone", { done: mode.plan.done, total: mode.plan.total })}
                </Link>
              ) : (
                t("me.career.notStarted")
              )}
            </dd>
          </div>
        </dl>

        <div className="flex flex-wrap gap-2">
          {!mode.plan.started && (mode.day == null || mode.day <= 90) && <StartPlanButton />}
          <AskButton label={t("me.career.logOneOnOne")} say={t("me.career.logOneOnOneSay")} />
          <AskButton label={t("me.career.writeReview")} say={t("me.career.writeReviewSay")} />
        </div>
      </CardContent>
    </Card>
  );
}
