import Link from "next/link";
import { BriefcaseBusinessIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { careerMode } from "@/lib/data/career";
import { VoiceDump } from "@/components/career/voice-dump";
import { AskButton, StartPlanButton } from "@/components/career/career-actions";
import { shortCivilDay } from "@/lib/time";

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
  const mode = await careerMode(userId);
  if (!mode.on) return null;

  if (!mode.role && mode.needsRole) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-[14px]">
            <BriefcaseBusinessIcon className="size-4" />
            Congratulations on {mode.needsRole.company}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-[13px]">
          <p className="text-muted-foreground">
            Add {mode.needsRole.roleTitle} at {mode.needsRole.company} to Me as your current role. From then on
            Hired keeps the record of the job: wins as they happen, 1:1 notes, a 90-day plan, and the review
            when it comes.
          </p>
          <div className="flex flex-wrap gap-2">
            <AskButton
              label="Add it for me"
              say={`I accepted the ${mode.needsRole.roleTitle} job at ${mode.needsRole.company}. Add it to Me as my current role and start my 90-day plan.`}
            />
            <Link href="/me" className="text-primary self-center text-[12.5px] hover:underline">
              Open Me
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
              {role.title} at {role.company}
            </Link>
          </span>
          <span className="text-faint text-[12px] font-normal">
            {mode.day != null && mode.day <= 90 ? `Day ${mode.day} · ` : ""}
            {mode.phaseLabel}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-[13px]">
        <p className="text-muted-foreground">{mode.nextStep}</p>

        <VoiceDump role={{ id: role.id, title: role.title, company: role.company }} />

        <dl className="grid grid-cols-3 gap-3 text-[12px]">
          <div>
            <dt className="text-faint">Last logged</dt>
            <dd>
              {mode.wins.lastLoggedDaysAgo == null
                ? "Never"
                : mode.wins.lastLoggedDaysAgo === 0
                  ? "Today"
                  : `${mode.wins.lastLoggedDaysAgo} days ago`}
            </dd>
          </div>
          <div>
            <dt className="text-faint">1:1 notes</dt>
            <dd>
              {mode.oneOnOnes.count === 0
                ? "None yet"
                : `${mode.oneOnOnes.count}, last ${shortCivilDay(mode.oneOnOnes.last!.on)}`}
            </dd>
          </div>
          <div>
            <dt className="text-faint">90-day plan</dt>
            <dd>
              {mode.plan.started ? (
                <Link href="/tasks" className="hover:underline">
                  {mode.plan.done} of {mode.plan.total} done
                </Link>
              ) : (
                "Not started"
              )}
            </dd>
          </div>
        </dl>

        <div className="flex flex-wrap gap-2">
          {!mode.plan.started && (mode.day == null || mode.day <= 90) && <StartPlanButton />}
          <AskButton label="Log a 1:1" say="Log my week: I just had a 1:1 with my manager." />
          <AskButton label="Write my review" say="Write my self-review from what I have logged on my current role." />
        </div>
      </CardContent>
    </Card>
  );
}
