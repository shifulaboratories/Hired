"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { MessageSquareIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAsk } from "@/components/assistant/ask";
import { startNinetyDayPlanAction } from "@/server/actions-career";
import { useT } from "@/components/locale";

/** Puts the 90-day plan on the current role. Same call as career_mode start_plan. */
export function StartPlanButton() {
  const t = useT();
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const result = await startNinetyDayPlanAction();
          if (!result.ok) {
            toast.error(result.reason);
            return;
          }
          toast.success(
            result.created > 0
              ? t.n("me.career.stepsAdded", result.created)
              : t("me.career.planAlready"),
          );
          router.refresh();
        })
      }
    >
      {pending ? t("me.career.adding") : t("me.career.startPlan")}
    </Button>
  );
}

/**
 * A sentence for the assistant: the built-in one when there is one, otherwise
 * copied for whichever assistant they connected. Never a feature of its own.
 */
export function AskButton({ say, label }: { say: string; label: string }) {
  const ask = useAsk();
  return (
    <Button size="sm" variant="ghost" onClick={() => ask(say)}>
      <MessageSquareIcon />
      {label}
    </Button>
  );
}
