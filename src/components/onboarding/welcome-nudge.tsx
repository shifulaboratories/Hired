import Link from "next/link";
import { ArrowRightIcon, SparklesIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SetupStatus } from "@/lib/data/onboarding";

/**
 * The one setup card on Today, pointing into the wizard.
 *
 * It replaced three cards, one per step, which read as three separate chores
 * in no particular order. Now Today says how far along you are and offers the
 * next step, and /welcome holds the steps in order. It disappears on its own
 * once the steps that matter are done, the same rule the strip had.
 */
export function WelcomeNudge({ status }: { status: SetupStatus }) {
  const done = status.steps.filter((step) => step.done).length;
  return (
    <div className="bg-card shadow-card flex flex-col gap-4 rounded-xl p-5 sm:flex-row sm:items-center">
      <div className="bg-primary-tint text-primary flex size-10 shrink-0 items-center justify-center rounded-xl">
        <SparklesIcon className="size-[18px]" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-muted-foreground text-[11px] font-semibold tracking-[0.14em] uppercase">
          {done} of {status.steps.length} done
        </div>
        <h3 className="text-[15px] font-semibold">Set up in one go</h3>
        <p className="text-muted-foreground mt-0.5 text-sm">
          Your resume, the jobs it finds, what you are chasing, and your assistant. A few minutes, one
          step at a time.
        </p>
      </div>
      <Button asChild>
        <Link href="/welcome">
          Start <ArrowRightIcon />
        </Link>
      </Button>
    </div>
  );
}
