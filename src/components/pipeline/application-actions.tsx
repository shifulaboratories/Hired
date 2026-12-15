"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  ClockIcon,
  ExternalLinkIcon,
  MessageSquarePlusIcon,
  MoreVerticalIcon,
  Trash2Icon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ACTIVITY_KEY, ACTIVITY_OPTIONS, STAGES, STAGE_KEY, STAGE_TONE } from "@/lib/stages";
import { useT } from "@/components/locale";
import type { ActivityType, Stage } from "@prisma/client";
import {
  addActivityAction,
  deleteApplicationAction,
  logFollowUpAction,
  moveStageAction,
  restoreRecordsAction,
  snoozeFollowUpAction,
} from "@/server/actions";
import { cn } from "@/lib/utils";
import { useMoveCard } from "@/components/pipeline/move-card";
import { linkHref } from "@/lib/social";

export type ActionTarget = {
  id: string;
  company: string;
  roleTitle: string;
  stage: Stage;
  jobUrl: string;
};

/**
 * The verbs, on the object you are already looking at.
 *
 * The board had none at all: moving a stage meant dragging, and logging what
 * happened meant opening the panel, finding the box and closing it again. One
 * component for the board card and the list row, because two menus offering
 * different things on the same application is how a product starts feeling
 * arbitrary.
 *
 * Every handler stops the event rather than preventing it. Radix composes its
 * own trigger handler after the child's and skips it entirely when the event
 * is already defaultPrevented, so preventDefault here would open nothing —
 * and the failure is silent.
 */
export function ApplicationActions({
  application,
  onDone,
  className,
}: {
  application: ActionTarget;
  /** Called after any write, so a board can refresh without a full reload. */
  onDone?: () => void;
  className?: string;
}) {
  const router = useRouter();
  const t = useT();
  const [pending, startTransition] = useTransition();
  const [logging, setLogging] = useState(false);
  const [body, setBody] = useState("");
  const [type, setType] = useState<ActivityType>("NOTE");
  const posting = linkHref(application.jobUrl);

  const moveCard = useMoveCard();

  /** Eight seconds to take it back: long enough to notice, short enough to forget. */
  const run = (work: () => Promise<unknown>, done: string, undo?: () => Promise<unknown>) => {
    startTransition(async () => {
      try {
        await work();
        toast.success(done, {
          duration: undo ? 8000 : undefined,
          action: undo
            ? {
                label: t("common.undo"),
                onClick: () => {
                  void undo()
                    .then(() => {
                      toast.success(t("application.putBack"));
                      onDone?.();
                      router.refresh();
                    })
                    .catch(() => toast.error(t("application.undoFailed")));
                },
              }
            : undefined,
        });
        onDone?.();
        router.refresh();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("application.didNotWork"));
      }
    });
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("application.actionsFor", { company: application.company })}
            className={cn("text-faint hover:text-foreground", className)}
            // The board's sensors are MouseSensor and TouchSensor, which
            // listen for mousedown and touchstart — not pointerdown — so
            // stopping only the pointer event let a press on the menu start a
            // drag. Stopped rather than prevented: Radix skips its own trigger
            // handler when the event is already defaultPrevented, and the
            // menu would silently never open.
            onPointerDown={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            onTouchStart={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
          >
            <MoreVerticalIcon />
          </Button>
        </DropdownMenuTrigger>
        {/* The menu and the dialog portal out of the card, but React's
            synthetic events still bubble through the React tree — so a press
            inside either would reach the draggable that rendered them. */}
        <DropdownMenuContent
          align="end"
          onClick={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
          onTouchStart={(event) => event.stopPropagation()}
        >
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>{t("application.moveTo")}</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {STAGES.map((stage) => (
                <DropdownMenuItem
                  key={stage}
                  disabled={pending || stage === application.stage}
                  onSelect={() =>
                    moveCard
                      ? moveCard(application.id, stage)
                      : run(
                          () => moveStageAction(application.id, stage),
                          t("application.stageMoved", { company: application.company, stage: t(STAGE_KEY[stage]) }),
                          () => moveStageAction(application.id, application.stage),
                        )
                  }
                >
                  <span
                    className="size-2 shrink-0 rounded-full"
                    style={{ background: STAGE_TONE[stage] }}
                  />
                  {t(STAGE_KEY[stage])}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>

          <DropdownMenuItem onSelect={() => setLogging(true)}>
            <MessageSquarePlusIcon /> {t("application.logWhatHappened")}
          </DropdownMenuItem>

          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <ClockIcon /> {t("activity.followUp")}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem
                disabled={pending}
                onSelect={() =>
                  run(() => logFollowUpAction(application.id), t("application.chasedDone"))
                }
              >
                {t("application.chased")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {[3, 7, 14].map((days) => (
                <DropdownMenuItem
                  key={days}
                  disabled={pending}
                  onSelect={() =>
                    run(() => snoozeFollowUpAction(application.id, days), t.n("application.snoozed", days))
                  }
                >
                  {t.n("application.pushOut", days)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>

          {posting && (
            <DropdownMenuItem asChild>
              <a href={posting} target="_blank" rel="noreferrer noopener">
                <ExternalLinkIcon /> {t("application.openThePosting")}
              </a>
            </DropdownMenuItem>
          )}

          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            // No confirm: a delete is an archive, and the toast's Undo puts it
            // back in one click. A dialog asking "are you sure" before an act
            // that can be undone is a question nobody reads.
            onSelect={() =>
              run(
                () => deleteApplicationAction(application.id),
                t("application.deleted", { company: application.company }),
                () => restoreRecordsAction("application", [application.id]),
              )
            }
          >
            <Trash2Icon /> {t("common.delete")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={logging} onOpenChange={setLogging}>
        <DialogContent
          className="max-w-lg"
          onClick={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
          onTouchStart={(event) => event.stopPropagation()}
        >
          <DialogHeader>
            <DialogTitle>{t("application.logWhatHappened")}</DialogTitle>
            <DialogDescription>
              {application.company} — {application.roleTitle}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Textarea
              autoFocus
              value={body}
              onChange={(event) => setBody(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault();
                  if (body.trim()) {
                    run(
                      () => addActivityAction({ applicationId: application.id, type, body: body.trim() }),
                      t("application.logged"),
                    );
                    setBody("");
                    setLogging(false);
                  }
                }
              }}
              placeholder={t("application.logDialogPlaceholder")}
              className="min-h-24"
            />
            <Select value={type} onValueChange={(value) => setType(value as ActivityType)}>
              <SelectTrigger size="sm" className="w-40" aria-label={t("application.kindOfTouch")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ACTIVITY_OPTIONS.map((option) => (
                  <SelectItem key={option} value={option}>
                    {t(ACTIVITY_KEY[option])}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setLogging(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="default"
              disabled={!body.trim() || pending}
              onClick={() => {
                run(
                  () => addActivityAction({ applicationId: application.id, type, body: body.trim() }),
                  t("application.logged"),
                );
                setBody("");
                setLogging(false);
              }}
            >
              {t("application.logIt")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
