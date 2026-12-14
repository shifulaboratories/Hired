"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { MessageSquareIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAsk } from "@/components/assistant/ask";
import { startNinetyDayPlanAction } from "@/server/actions-career";

/** Puts the 90-day plan on the current role. Same call as career_mode start_plan. */
export function StartPlanButton() {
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
              ? `${result.created} dated steps added to your tasks.`
              : "The plan was already on this role.",
          );
          router.refresh();
        })
      }
    >
      {pending ? "Adding…" : "Start the 90-day plan"}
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
