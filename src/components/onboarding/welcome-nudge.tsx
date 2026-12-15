import Link from "next/link";
import { ArrowRightIcon, SparklesIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SetupStatus } from "@/lib/data/onboarding";
import { getT } from "@/lib/i18n-server";

/**
 * The one setup card on Today, pointing into the wizard.
 *
 * It replaced three cards, one per step, which read as three separate chores
 * in no particular order. Now Today says how far along you are and offers the
 * next step, and /welcome holds the steps in order. It disappears on its own
 * once the steps that matter are done, the same rule the strip had.
 */
export async function WelcomeNudge({ status }: { status: SetupStatus }) {
  const t = await getT();
  const done = status.steps.filter((step) => step.done).length;
  return (
    <div className="bg-card shadow-card flex flex-col gap-4 rounded-xl p-5 sm:flex-row sm:items-center">
      <div className="bg-primary-tint text-primary flex size-10 shrink-0 items-center justify-center rounded-xl">
        <SparklesIcon className="size-[18px]" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-muted-foreground text-[11px] font-semibold tracking-[0.14em] uppercase">
          {t("today.nudge.progress", { done, total: status.steps.length })}
        </div>
        <h3 className="text-[15px] font-semibold">{t("today.nudge.title")}</h3>
        <p className="text-muted-foreground mt-0.5 text-sm">
          {t("today.nudge.body")}
        </p>
      </div>
      <Button asChild>
        <Link href="/welcome">
          {t("today.start")} <ArrowRightIcon />
        </Link>
      </Button>
    </div>
  );
}
