import Link from "next/link";
import { ArrowRightIcon, BrainIcon, CheckIcon, KanbanIcon, PlugZapIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SetupStatus } from "@/lib/data/onboarding";
import { cn } from "@/lib/utils";
import { getT } from "@/lib/i18n-server";
import type { MessageKey } from "@/lib/i18n";

/**
 * The first ten minutes, and nothing else.
 *
 * A new workspace used to render four cards agreeing that nothing has
 * happened — zeros, an empty chase list, a diagnosis with no data. This
 * replaces them while any step is outstanding and disappears on its own once
 * they are all done: no dismiss button, because a step that is finished is
 * finished and a step that is not is the only thing worth reading.
 */
export const SETUP_COPY = {
  track: {
    icon: KanbanIcon,
    title: "today.setup.track.title",
    body: "today.setup.track.body",
    href: "/applications?new=1",
    cta: "today.setup.track.cta",
  },
  history: {
    icon: BrainIcon,
    title: "today.setup.history.title",
    body: "today.setup.history.body",
    href: "/me?import=1",
    cta: "today.setup.history.cta",
  },
  connect: {
    icon: PlugZapIcon,
    title: "today.setup.connect.title",
    body: "today.setup.connect.body",
    href: "/settings?connect=1",
    cta: "today.showMeHow",
  },
} as const satisfies Record<string, { icon: unknown; title: MessageKey; body: MessageKey; href: string; cta: MessageKey }>;

/** The strip, with its words in the reader's language. */
export async function SetupStrip({ status }: { status: SetupStatus }) {
  const t = await getT();
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
      {status.steps.map((step, index) => {
        const copy = SETUP_COPY[step.key];
        return (
          <div
            key={step.key}
            className={cn(
              "bg-card shadow-card rounded-xl p-5",
              step.done && "opacity-60",
            )}
          >
            <div
              className={cn(
                "mb-4 flex size-10 items-center justify-center rounded-xl",
                step.done ? "bg-success-tint text-success" : "bg-primary-tint text-primary",
              )}
            >
              {step.done ? <CheckIcon className="size-[18px]" /> : <copy.icon className="size-[18px]" />}
            </div>
            <div className="text-muted-foreground mb-1 text-[11px] font-semibold tracking-[0.14em] uppercase">
              {step.done ? t("common.done") : t("today.setup.step", { n: index + 1 })}
            </div>
            <h3 className="text-[15px] font-semibold">{t(copy.title)}</h3>
            <p className="text-muted-foreground mt-2 text-sm leading-relaxed">
              {step.done ? step.detail : t(copy.body)}
            </p>
            {!step.done && (
              <Button asChild variant="outline" size="sm" className="mt-5 w-fit">
                <Link href={copy.href}>
                  {t(copy.cta)} <ArrowRightIcon />
                </Link>
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
}
