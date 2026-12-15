"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MoonIcon, XIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Term } from "@/components/term";
import { Rich, useT } from "@/components/locale";
import { closeAsGhostedAction, restoreStagesAction } from "@/server/actions-qol";

export type QuietRow = { id: string; company: string; roleTitle: string; quietDays: number };

/**
 * A gentle offer to close what has gone quiet, in one go.
 *
 * Only applications past the quiet rule (src/lib/quiet.ts) are offered, every
 * one is ticked and can be unticked, and closing gives each the Ghosted loss
 * reason through the same move move_application_stage makes, with eight
 * seconds to take it back. Hiding it is for this visit only: the list is
 * worked out fresh each time, so it comes back when something new goes quiet,
 * and never nags about a set that has already been answered.
 */
export function GhostedCleanup({ rows }: { rows: QuietRow[] }) {
  const router = useRouter();
  const t = useT();
  const [hidden, setHidden] = useState(false);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState(() => new Set(rows.map((row) => row.id)));
  const [pending, start] = useTransition();

  if (hidden || rows.length === 0) return null;

  const close = () =>
    start(async () => {
      try {
        const result = await closeAsGhostedAction([...picked]);
        const n = result.moved.length;
        toast.success(t.n("board.bulk.ghosted", n), {
          duration: 8000,
          action: {
            label: t("common.undo"),
            onClick: () => void restoreStagesAction(result.before).then(() => router.refresh()),
          },
        });
        setHidden(true);
        router.refresh();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("board.bulk.closeFailed"));
      }
    });

  return (
    <div className="bg-card shadow-card mb-4 rounded-xl px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <MoonIcon className="text-muted-foreground size-4" />
        <p className="min-w-0 flex-1 text-[13px]">
          <Rich
            text={t.n("board.ghost.offer", rows.length)}
            slots={{ term: <Term word="ghosted">{t("board.ghost.term")}</Term> }}
          />
        </p>
        <Button size="xs" variant="outline" onClick={() => setOpen((value) => !value)}>
          {open ? t("board.ghost.hide") : t("board.ghost.review")}
        </Button>
        <Button
          size="xs"
          variant="ghost"
          className="text-muted-foreground"
          aria-label={t("board.ghost.notNow")}
          onClick={() => setHidden(true)}
        >
          <XIcon />
        </Button>
      </div>
      {open && (
        <div className="mt-2 border-t pt-2">
          <ul className="space-y-1">
            {rows.map((row) => (
              <li key={row.id} className="flex items-center gap-2 text-[12.5px]">
                <Checkbox
                  id={`ghost-${row.id}`}
                  checked={picked.has(row.id)}
                  onCheckedChange={(checked) =>
                    setPicked((current) => {
                      const next = new Set(current);
                      if (checked) next.add(row.id);
                      else next.delete(row.id);
                      return next;
                    })
                  }
                />
                <label htmlFor={`ghost-${row.id}`} className="min-w-0 flex-1 truncate">
                  <span className="font-medium">{row.company}</span>{" "}
                  <span className="text-muted-foreground">{row.roleTitle}</span>
                </label>
                <span className="text-faint nums shrink-0">{t("board.card.quiet", { days: row.quietDays })}</span>
              </li>
            ))}
          </ul>
          <Button size="sm" className="mt-2" disabled={pending || picked.size === 0} onClick={close}>
            {t("board.ghost.close", { count: picked.size })}
          </Button>
        </div>
      )}
    </div>
  );
}
