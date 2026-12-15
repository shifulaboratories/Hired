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
import { Rich, useT } from "@/components/locale";
import type { MessageKey } from "@/lib/i18n";

import { WIZARD_STEPS, type WizardStep } from "@/lib/welcome-steps";

const STEP_COPY: Record<WizardStep, { label: MessageKey; icon: typeof BrainIcon }> = {
  resume: { label: "today.wizard.rail.resume", icon: BrainIcon },
  roles: { label: "today.wizard.rail.roles", icon: ListChecksIcon },
  targets: { label: "today.wizard.rail.targets", icon: TargetIcon },
  tracker: { label: "today.wizard.rail.tracker", icon: KanbanIcon },
  assistant: { label: "today.wizard.rail.assistant", icon: PlugZapIcon },
  finish: { label: "date.today", icon: FlagIcon },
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
  const t = useT();
  const index = WIZARD_STEPS.indexOf(step);
  const prev = index > 0 ? WIZARD_STEPS[index - 1] : null;
  const next = index < WIZARD_STEPS.length - 1 ? WIZARD_STEPS[index + 1] : null;

  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-[12rem_minmax(0,1fr)]">
      <ol className="flex gap-1 overflow-x-auto md:flex-col" aria-label={t("today.wizard.steps")}>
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
                <span className="hidden sm:inline">{t(copy.label)}</span>
              </Link>
            </li>
          );
        })}
      </ol>

      <Card>
        <CardContent className="space-y-4 py-6">
          {step === "resume" && (
            <Step
              title={t("today.wizard.resume.title")}
              body={t("today.wizard.resume.body")}
              done={completion.resume}
              doneText={t("today.wizard.resume.done")}
            >
              <ImportDialog />
            </Step>
          )}

          {step === "roles" && (
            <Step
              title={t("today.wizard.roles.title")}
              body={t("today.wizard.roles.body")}
              done={false}
            >
              {roles.length === 0 ? (
                <p className="text-muted-foreground text-[13px]">
                  <Rich
                    text={t("today.wizard.roles.empty")}
                    slots={{
                      me: (
                        <Link href="/me?new=role" className="underline underline-offset-2">
                          {t("nav.me")}
                        </Link>
                      ),
                    }}
                  />
                </p>
              ) : (
                <ul className="divide-y rounded-lg border">
                  {roles.map((role) => (
                    <li key={role.id} className="flex items-center gap-3 px-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13.5px] font-medium">
                          {role.title}
                          {role.company && (
                            <span className="text-muted-foreground"> {t("today.wizard.roles.at", { company: role.company })}</span>
                          )}
                        </div>
                        <div className="text-muted-foreground text-[12px]">
                          {role.dates || t("today.wizard.roles.noDates")} · {t.n("today.wizard.roles.highlights", role.highlights)}
                        </div>
                      </div>
                      <Button asChild variant="ghost" size="xs">
                        <Link href={`/me/${role.id}`}>{t("today.wizard.roles.fix")}</Link>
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
              title={t("today.wizard.tracker.title")}
              body={t("today.wizard.tracker.body")}
              done={completion.tracker}
              doneText={t("today.wizard.tracker.done")}
            >
              <div className="flex flex-wrap gap-2">
                <ImportSheetDialog />
                <Button asChild variant="ghost">
                  <Link href="/applications?new=1">{t("today.wizard.tracker.addOne")}</Link>
                </Button>
              </div>
            </Step>
          )}

          {step === "assistant" && (
            <Step
              title={t("today.wizard.assistant.title")}
              body={t("today.wizard.assistant.body")}
              done={completion.assistant}
              doneText={t("today.wizard.assistant.done")}
            >
              <Button asChild>
                <Link href="/settings?connect=1">
                  <PlugZapIcon /> {t("today.showMeHow")}
                </Link>
              </Button>
            </Step>
          )}

          {step === "finish" && (
            <Step
              title={t("today.wizard.finish.title")}
              body={t("today.wizard.finish.body")}
              done={false}
            >
              <Button asChild>
                <Link href="/">
                  {t("today.wizard.finish.go")} <ArrowRightIcon />
                </Link>
              </Button>
            </Step>
          )}

          <div className="flex items-center justify-between border-t pt-4">
            {prev ? (
              <Button asChild variant="ghost" size="sm">
                <Link href={`/welcome?step=${prev}`}>
                  <ArrowLeftIcon /> {t("common.back")}
                </Link>
              </Button>
            ) : (
              <span />
            )}
            {next && (
              <Button asChild variant="outline" size="sm">
                <Link href={`/welcome?step=${next}`}>
                  {completion[step] || step === "roles" ? t("today.next") : t("today.wizard.skipForNow")} <ArrowRightIcon />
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
  const t = useT();
  return (
    <Step
      title={t("today.wizard.targets.title")}
      body={t("today.wizard.targets.body")}
      done={done}
      doneText={t("today.wizard.targets.done")}
    >
      <SearchPlanForm
        initial={plan}
        submitLabel={done ? t("today.wizard.targets.save") : t("today.wizard.targets.saveContinue")}
        onSaved={() => router.push("/welcome?step=tracker")}
      />
    </Step>
  );
}
