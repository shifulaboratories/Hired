"use client";

import { useState } from "react";
import { EllipsisIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useT } from "@/components/locale";

/**
 * Fields, Views, Share and Export, folded behind one button on a phone.
 *
 * At phone width the toolbar wrapped eight controls onto three rows and pushed
 * the first card below the fold. These four are the ones you reach for least
 * — they arrange or send the board rather than look at it — so below the `sm`
 * breakpoint they wait behind More, and from `sm` up they sit in the row as
 * they always did (`sm:contents` drops the wrapper out of the layout).
 */
export function ToolbarMore({ children }: { children: React.ReactNode }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="shrink-0 sm:hidden"
        aria-expanded={open}
        aria-controls="pipeline-toolbar-more"
        onClick={() => setOpen((value) => !value)}
      >
        <EllipsisIcon className="size-3.5" /> {t("board.toolbar.more")}
      </Button>
      <div
        id="pipeline-toolbar-more"
        className={cn(
          "order-last w-full flex-wrap items-center gap-2 sm:order-none sm:contents",
          open ? "flex" : "hidden",
        )}
      >
        {children}
      </div>
    </>
  );
}
