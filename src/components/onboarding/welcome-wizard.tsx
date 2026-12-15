"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BrainIcon,
  CheckIcon,
  FlagIcon,
  KanbanIcon,
  ListChecksIcon,
  PlugZapIcon,
  TargetIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ImportDialog } from "@/components/me/import-dialog";
import { ImportSheetDialog } from "@/components/pipeline/import-sheet-dialog";
import { SearchPlanForm, type PlanInitial } from "@/components/plan/search-plan-editor";
import { cn } from "@/lib/utils";

import { WIZARD_STEPS, type WizardStep } from "@/lib/welcome-steps";

const STEP_COPY: Record<WizardStep, { label: string; icon: typeof BrainIcon }> = {
  resume: { label: "Your resume", icon: BrainIcon },
  roles: { label: "Your jobs", icon: ListChecksIcon },
  targets: { label: "What you want", icon: TargetIcon },
  tracker: { label: "What you're chasing", icon: KanbanIcon },
  assistant: { label: "Your assistant", icon: PlugZapIcon },
  finish: { label: "Today", icon: FlagIcon },
};

type RoleRow = { id: string; title: string; company: string; dates: string; highlights: number };

/**
 * The steps themselves. Each one is a door into a component that already
 * exists — the import dialog, the spreadsheet import, the connect panel — so
 * there is one implementation of every write, and the wizard is only the
 * order. The rail on the left ticks itself from what is on file, never from a
 * flag, so a step done anywhere else in the app shows as done here too.
 */
export function WelcomeWizard({
  step,
  completion,
  roles,
  plan,
}: {
  step: WizardStep;
  completion: Record<WizardStep, boolean>;
  roles: RoleRow[];
  /** The search plan as it stands, so the targets step edits rather than restarts it. */
  plan: PlanInitial;
}) {
  const index = WIZARD_STEPS.indexOf(step);
  const prev = index > 0 ? WIZARD_STEPS[index - 1] : null;
  const next = index < WIZARD_STEPS.length - 1 ? WIZARD_STEPS[index + 1] : null;

  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-[12rem_minmax(0,1fr)]">
      <ol className="flex gap-1 overflow-x-auto md:flex-col" aria-label="Steps">
        {WIZARD_STEPS.map((key, position) => {
          const copy = STEP_COPY[key];
          const current = key === step;
          return (
            <li key={key} className="shrink-0">
              <Link
                href={`/welcome?step=${key}`}
                aria-current={current ? "step" : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors",
                  current ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span
                  className={cn(
                    "flex size-6 shrink-0 items-center justify-center rounded-full border text-[11px]",
                    completion[key] && "bg-success-tint text-success border-transparent",
                    current && !completion[key] && "border-primary text-primary",
                  )}
                >
                  {completion[key] ? <CheckIcon className="size-3.5" /> : position + 1}
                </span>
                <span className="hidden sm:inline">{copy.label}</span>
              </Link>
            </li>
          );
        })}
      </ol>

      <Card>
        <CardContent className="space-y-4 py-6">
          {step === "resume" && (
            <Step
              title="Drop in your resume"
              body="Paste it or drop the PDF. It is read into Me: every job, its dates and what you did there. Nothing is invented, and you check each field before anything saves."
              done={completion.resume}
              doneText="There is history on file. Add another resume any time to fill in more."
            >
              <ImportDialog />
            </Step>
          )}

          {step === "roles" && (
            <Step
              title="Check the jobs it found"
              body="These are what every resume will be written from. Fix a title or a date now and it is right everywhere later."
              done={false}
            >
              {roles.length === 0 ? (
                <p className="text-muted-foreground text-[13px]">
                  Nothing yet. Go back a step and drop in a resume, or add a job by hand on{" "}
                  <Link href="/me?new=role" className="underline underline-offset-2">
                    Me
                  </Link>
                  .
                </p>
              ) : (
                <ul className="divide-y rounded-lg border">
                  {roles.map((role) => (
                    <li key={role.id} className="flex items-center gap-3 px-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13.5px] font-medium">
                          {role.title}
                          {role.company && <span className="text-muted-foreground"> at {role.company}</span>}
                        </div>
                        <div className="text-muted-foreground text-[12px]">
                          {role.dates || "No dates yet"} · {role.highlights} highlight
                          {role.highlights === 1 ? "" : "s"}
                        </div>
                      </div>
                      <Button asChild variant="ghost" size="xs">
                        <Link href={`/me/${role.id}`}>Fix</Link>
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </Step>
          )}

          {step === "targets" && <TargetsStep plan={plan} done={completion.targets} />}

          {step === "tracker" && (
            <Step
              title="Bring in what you are already chasing"
              body="A spreadsheet, a Huntr or Teal export, or a CSV. Each row becomes a card on the board, in the stage it was in. Or add one job by pasting its link."
              done={completion.tracker}
              doneText="There are jobs on the board. Import more any time from the board's menu."
            >
              <div className="flex flex-wrap gap-2">
                <ImportSheetDialog />
                <Button asChild variant="ghost">
                  <Link href="/applications?new=1">Add one job instead</Link>
                </Button>
              </div>
            </Step>
          )}

          {step === "assistant" && (
            <Step
              title="Connect your assistant"
              body="Optional, and the best part. Once Claude or another assistant is connected you can say “I applied to Figma yesterday” and it files it, or “tailor my resume to this posting” and it writes from what is in Me."
              done={completion.assistant}
              doneText="An assistant has used this account. You're set."
            >
              <Button asChild>
                <Link href="/settings?connect=1">
                  <PlugZapIcon /> Show me how
                </Link>
              </Button>
            </Step>
          )}

          {step === "finish" && (
            <Step
              title="That's the first hour"
              body="Today now holds what is waiting on you: follow-ups, anything your assistant proposes, and the jobs you are chasing. Come back to any step from the command menu with “Set up”."
              done={false}
            >
              <Button asChild>
                <Link href="/">
                  Go to Today <ArrowRightIcon />
                </Link>
              </Button>
            </Step>
          )}

          <div className="flex items-center justify-between border-t pt-4">
            {prev ? (
              <Button asChild variant="ghost" size="sm">
                <Link href={`/welcome?step=${prev}`}>
                  <ArrowLeftIcon /> Back
                </Link>
              </Button>
            ) : (
              <span />
            )}
            {next && (
              <Button asChild variant="outline" size="sm">
                <Link href={`/welcome?step=${next}`}>
                  {completion[step] || step === "roles" ? "Next" : "Skip for now"} <ArrowRightIcon />
                </Link>
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function Step({
  title,
  body,
  done,
  doneText,
  children,
}: {
  title: string;
  body: string;
  done: boolean;
  doneText?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        <p className="text-muted-foreground mt-1 text-[13.5px] leading-relaxed">{body}</p>
      </div>
      {done && doneText && (
        <p className="bg-success-tint text-success flex items-center gap-2 rounded-lg px-3 py-2 text-[13px]">
          <CheckIcon className="size-4 shrink-0" /> {doneText}
        </p>
      )}
      {children}
    </div>
  );
}

/**
 * Target titles, locations and a salary floor: the search plan's own form,
 * inline. Saving it is the same write as the plan card on Today and
 * set_search_plan, and the feed is re-scored against it straight away.
 */
function TargetsStep({ plan, done }: { plan: PlanInitial; done: boolean }) {
  const router = useRouter();
  return (
    <Step
      title="Say what you are looking for"
      body="The titles you want, where, and the salary you won't go below. Today, the matched jobs and your weekly digest steer by it. Only the titles matter to start; the rest can wait."
      done={done}
      doneText="There is a plan. Change it any time from the plan card on Today."
    >
      <SearchPlanForm
        initial={plan}
        submitLabel={done ? "Save plan" : "Save and continue"}
        onSaved={() => router.push("/welcome?step=tracker")}
      />
    </Step>
  );
}
