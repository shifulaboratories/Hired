import { planWeek } from "@/lib/data/search-plan";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { CompassIcon } from "lucide-react";
import { SearchPlanEditor } from "@/components/plan/search-plan-editor";

/**
 * The search plan on Today: this week against it, and — Friday to Sunday —
 * the retro in a few sentences. With no plan yet it is one line and a button,
 * because the feed, the digest and Today all steer by the plan and the first
 * thing to do is set one.
 *
 * A server component: Today mounts it with the user's id and nothing else.
 * The editor is the only client part.
 */
export async function SearchPlanCard({ userId }: { userId: string }) {
  const week = await planWeek(userId);
  const { plan } = week;
  const initial = {
    titles: plan.titles,
    locations: plan.locations,
    companies: plan.companies,
    salaryFloor: plan.salaryFloor,
    salaryCurrency: plan.salaryCurrency,
    weeklyApplications: plan.weeklyApplications,
    weeklyOutreach: plan.weeklyOutreach,
  };

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
        <CardTitle className="flex items-center gap-2 text-[15px]">
          <CompassIcon className="text-muted-foreground size-4" />
          {week.isRetroDay && plan.exists
            ? "Your week against the plan"
            : "Your plan"}
        </CardTitle>
        <SearchPlanEditor initial={initial} exists={plan.exists} />
      </CardHeader>
      <CardContent className="space-y-3">
        {!plan.exists ? (
          <p className="text-muted-foreground text-[13px]">
            Say what you are looking for once: the titles, where, the least you
            would take and how much you mean to do a week. The jobs feed and
            this page steer by it.
          </p>
        ) : (
          <>
            <p className="text-muted-foreground text-[12px]">
              {[
                plan.titles.join(", "),
                plan.locations.length > 0 ? plan.locations.join(", ") : "",
                plan.salaryFloor
                  ? `at least ${plan.salaryFloor.toLocaleString()}${plan.salaryCurrency ? ` ${plan.salaryCurrency}` : ""}`
                  : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {week.sent.target > 0 && (
              <Meter
                label="Applications this week"
                actual={week.sent.actual}
                target={week.sent.target}
              />
            )}
            {week.outreach.target > 0 && (
              <Meter
                label="People contacted"
                actual={week.outreach.actual}
                target={week.outreach.target}
              />
            )}
            {week.isRetroDay && (
              <ul className="text-[13px] leading-relaxed">
                {week.lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function Meter({
  label,
  actual,
  target,
}: {
  label: string;
  actual: number;
  target: number;
}) {
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-[12px]">
        <span className="text-muted-foreground">{label}</span>
        <span className="nums">
          {actual} of {target}
        </span>
      </div>
      <Progress value={Math.min(100, Math.round((actual / target) * 100))} />
    </div>
  );
}
