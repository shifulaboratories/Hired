"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { markMailReadAction } from "@/server/actions-career";

/** "That one is nothing": off the reading queue without opening it. */
export function DismissMailButton({ threadId }: { threadId: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Button
      size="icon-sm"
      variant="ghost"
      disabled={pending}
      aria-label="Nothing to read here"
      onClick={() =>
        start(async () => {
          await markMailReadAction([threadId]);
          router.refresh();
        })
      }
    >
      <XIcon />
    </Button>
  );
}
