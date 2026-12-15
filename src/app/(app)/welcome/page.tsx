import { PageHeader, PageShell } from "@/components/page-header";
import { WelcomeWizard } from "@/components/onboarding/welcome-wizard";
import { WIZARD_STEPS, type WizardStep } from "@/lib/welcome-steps";
import { requireUser } from "@/lib/auth";
import { setupStatus } from "@/lib/data/onboarding";
import { listRoles } from "@/lib/data/me";
import { getSearchPlan } from "@/lib/data/search-plan";
import { getT } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

/**
 * The first hour, as one flow.
 *
 * Setup used to be three cards on Today, an import dialog on Me, a spreadsheet
 * import on the board and a connect panel in Settings — four places, found in
 * whatever order somebody stumbled on them. This walks the same pieces in the
 * order that makes the next one easier: what you have done, then what you
 * want, then what you are already chasing, then the assistant that keeps it
 * all up to date. Every step is the existing screen's own component; nothing
 * here writes anything the rest of the app does not already write.
 *
 * `?step=` is the address, so Back works and a step can be linked to.
 */
export default async function WelcomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const t = await getT();
  const params = await searchParams;
  const asked = Array.isArray(params.step) ? params.step[0] : params.step;
  const [status, roles, plan] = await Promise.all([
    setupStatus(user.id),
    listRoles(user.id),
    getSearchPlan(user.id),
  ]);
  const done = (key: "history" | "track" | "connect") =>
    status.steps.find((step) => step.key === key)?.done ?? false;

  // Land on the first step that is not done, unless one was asked for.
  const completion: Record<WizardStep, boolean> = {
    resume: done("history"),
    roles: roles.length > 0,
    // Titles are what the feed matches on; a plan without them steers nothing.
    targets: plan.exists && plan.titles.length > 0,
    tracker: done("track"),
    assistant: done("connect"),
    finish: false,
  };
  const step: WizardStep = WIZARD_STEPS.includes(asked as WizardStep)
    ? (asked as WizardStep)
    : (WIZARD_STEPS.find((key) => key !== "roles" && key !== "targets" && !completion[key]) ?? "finish");

  return (
    <PageShell className="max-w-3xl">
      <PageHeader
        eyebrow={t("today.welcome.eyebrow")}
        title={t("today.welcome.title")}
        description={t("today.welcome.description")}
      />
      <WelcomeWizard
        step={step}
        completion={completion}
        roles={roles.map((role) => ({
          id: role.id,
          title: role.title,
          company: role.company,
          dates: [role.startDate, role.isCurrent ? t("today.welcome.now") : role.endDate].filter(Boolean).join(" – "),
          highlights: role._count.highlights,
        }))}
        plan={{
          titles: plan.titles,
          locations: plan.locations,
          companies: plan.companies,
          salaryFloor: plan.salaryFloor,
          salaryCurrency: plan.salaryCurrency,
          weeklyApplications: plan.weeklyApplications,
          weeklyOutreach: plan.weeklyOutreach,
        }}
      />
    </PageShell>
  );
}
