"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Columns3Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { setPipelineFieldsAction } from "@/server/actions";
import { FIELDS, storedFields, type PipelineView } from "@/lib/pipeline-fields";
import { useT } from "@/components/locale";
import type { MessageKey } from "@/lib/i18n";

/** Each view's field labels as catalog keys; a key missing here shows the catalogue's own English. */
const FIELD_KEY: Record<PipelineView, Record<string, MessageKey>> = {
  board: {
    location: "board.col.location",
    salary: "board.col.salary",
    followUp: "board.fields.nextFollowUp",
    quiet: "board.fields.quietFor",
    resume: "board.filter.resume",
    activity: "board.fields.activityCount",
    tags: "board.filter.tags",
    nextStep: "board.fields.nextStep",
    readiness: "board.fields.readiness",
  },
  list: {
    followUp: "board.col.followUp",
    waiting: "board.col.waiting",
    quiet: "board.col.quiet",
    salary: "board.col.salary",
    location: "board.col.location",
    activity: "board.col.log",
    updated: "board.col.touched",
  },
  calendar: {
    detail: "board.fields.detail",
    stage: "board.col.stage",
  },
};

/** Two sentences per view rather than one with the view's name dropped in: the name changes the grammar. */
const VIEW_COPY = {
  board: { aria: "board.fields.aria.board", hint: "board.fields.hint.board" },
  list: { aria: "board.fields.aria.list", hint: "board.fields.hint.list" },
  calendar: { aria: "board.fields.aria.calendar", hint: "board.fields.hint.calendar" },
} as const satisfies Record<PipelineView, { aria: MessageKey; hint: MessageKey }>;

/**
 * How much each view shows before you open anything.
 *
 * It sits in the pipeline toolbar rather than in Settings, because it is about
 * the screen you are looking at and the answer is different for each of the
 * three. The catalogue is per-view for the same reason: a board card and a
 * calendar chip have nothing in common except that both can be too busy.
 *
 * The choice is stored on the profile, not in the URL: a saved view is a cut of
 * the data, and how much of each row you like seeing is not.
 */
export function FieldsMenu({
  view,
  visible,
}: {
  view: PipelineView;
  visible: string[];
}) {
  const router = useRouter();
  const t = useT();
  const [pending, startTransition] = useTransition();
  // Local, not derived from the prop. The prop only moves after the action and
  // router.refresh() have both landed, so two clicks in quick succession would
  // each compute their payload from the pre-first-click set and the second
  // would silently undo the first. It also means the box responds on click
  // rather than after a round trip.
  const [on, setOn] = useState<Set<string>>(() => new Set(visible));
  useEffect(() => setOn(new Set(visible)), [visible]);
  const catalogue = FIELDS[view];

  const toggle = (key: string) => {
    const next = new Set(on);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setOn(next);
    startTransition(async () => {
      try {
        await setPipelineFieldsAction(view, storedFields(view, next));
        router.refresh();
      } catch (error) {
        setOn(on);
        toast.error(error instanceof Error ? error.message : t("board.saveFailed"));
      }
    });
  };

  const reset = () =>
    startTransition(async () => {
      try {
        // The empty array is "I have never chosen", which is what puts the
        // defaults back — including any field added to the catalogue since.
        await setPipelineFieldsAction(view, []);
        router.refresh();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("board.fields.resetFailed"));
      }
    });

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="shrink-0"
          aria-label={t(VIEW_COPY[view].aria)}
          aria-busy={pending}
        >
          <Columns3Icon />
          {t("board.fields.button")}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-60 p-2">
        <p className="text-faint px-1 pb-1.5 text-[11.5px]">
          {t(VIEW_COPY[view].hint)}
        </p>
        <ul>
          {catalogue.map((field) => {
            const label = FIELD_KEY[view][field.key] ? t(FIELD_KEY[view][field.key]) : field.label;
            return (
            <li key={field.key}>
              <label className="hover:bg-accent/60 flex cursor-pointer items-center gap-2 rounded-control px-1.5 py-1.5 text-[13px]">
                <Checkbox
                  checked={on.has(field.key)}
                  onCheckedChange={() => toggle(field.key)}
                  aria-label={label}
                />
                <span className="min-w-0 flex-1 truncate">{label}</span>
                {field.wide && (
                  <span className="text-faint shrink-0 text-[11px]">{t("board.fields.wide")}</span>
                )}
              </label>
            </li>
            );
          })}
        </ul>
        <Button
          variant="ghost"
          size="xs"
          className="text-muted-foreground mt-1 w-full"
          onClick={reset}
          disabled={pending}
        >
          {t("board.fields.reset")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
