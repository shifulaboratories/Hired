"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Stage } from "@prisma/client";
import { ArrowRightIcon, CalendarClockIcon, ChevronRightIcon, PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { QuickLog } from "@/components/dashboard/quick-log";
import { moveStageAction } from "@/server/actions";
import { STAGE_KEY, STAGE_TONE } from "@/lib/stages";
import { useT } from "@/components/locale";
import { cn } from "@/lib/utils";

export type MobileCard = {
  id: string;
  company: string;
  roleTitle: string;
  stage: Stage;
  /** "in 2 days", "3 days ago", or "" — worked out on the server in their zone. */
  followUp: string;
  followUpOverdue: boolean;
  quietDays: number;
};

export type TodayInterview = {
  id: string;
  applicationId: string;
  company: string;
  roleTitle: string;
  label: string;
  time: string;
};

/** The stages a card can be moved to from the sheet, in board order. */
const MOVE_TO: Stage[] = ["WISHLIST", "APPLIED", "INTERVIEWING", "OFFER", "ACCEPTED", "LOST"];

/**
 * The board, built for a thumb.
 *
 * The desktop board shrunk to a phone is four columns you scroll sideways
 * through by accident while trying to scroll down. This is one stage at a
 * time: a strip of stage chips on top, and under it the stages side by side
 * with scroll snapping, so a swipe moves exactly one stage and the chip
 * follows. Cards are rows you tap to open; moving one is a sheet of stages,
 * because a long-press drag on a phone fights the page's own scrolling.
 *
 * Above it, today's interviews, each a tap from its interview day page; below
 * it, one button that opens the same paste box Today has, in a bottom sheet.
 *
 * The desktop board stays exactly as it was from md up; this renders only
 * below that.
 */
export function MobileBoard({
  stages,
  cards,
  interviews,
  hasApplications,
}: {
  stages: Stage[];
  cards: MobileCard[];
  interviews: TodayInterview[];
  hasApplications: boolean;
}) {
  const router = useRouter();
  const t = useT();
  const strip = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [moving, setMoving] = useState<MobileCard | null>(null);
  const [capture, setCapture] = useState(false);
  const [pending, start] = useTransition();

  // The chip follows the swipe: whichever column is most in view.
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    const onScroll = () => setActive(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  const goTo = (index: number) => {
    const el = strip.current;
    if (!el) return;
    el.scrollTo({ left: index * el.clientWidth, behavior: "smooth" });
  };

  const move = (card: MobileCard, stage: Stage) =>
    start(async () => {
      try {
        await moveStageAction(card.id, stage);
        toast.success(t("board.card.moved", { company: card.company, stage: t(STAGE_KEY[stage]) }));
        setMoving(null);
        router.refresh();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("board.mobile.moveFailed"));
      }
    });

  return (
    <div className="-mx-4 space-y-3">
      {interviews.length > 0 && (
        <div className="mx-4 rounded-xl border bg-[color-mix(in_srgb,var(--primary)_6%,transparent)] p-3">
          <div className="text-primary mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.12em] uppercase">
            <CalendarClockIcon className="size-3.5" /> {t("board.mobile.interviewsToday")}
          </div>
          <ul className="space-y-1">
            {interviews.map((interview) => (
              <li key={interview.id}>
                <Link
                  href={`/applications/${interview.applicationId}/interview`}
                  className="flex min-h-11 items-center gap-3 rounded-lg px-1"
                >
                  <span className="nums w-14 shrink-0 text-[13px] font-semibold">{interview.time}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium">{interview.company}</span>
                    <span className="text-muted-foreground block truncate text-[12px]">
                      {interview.label || interview.roleTitle}
                    </span>
                  </span>
                  <ChevronRightIcon className="text-muted-foreground size-4" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* The stage chips. Tapping one scrolls to it; swiping moves the chip. */}
      <div className="flex gap-1.5 overflow-x-auto px-4 pb-1" role="tablist" aria-label={t("board.mobile.stages")}>
        {stages.map((stage, index) => {
          const count = cards.filter((card) => card.stage === stage).length;
          return (
            <button
              key={stage}
              type="button"
              role="tab"
              aria-selected={index === active}
              onClick={() => goTo(index)}
              className={cn(
                "flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors",
                index === active ? "bg-foreground text-background border-transparent" : "bg-card text-muted-foreground",
              )}
            >
              <span className="size-2 rounded-full" style={{ background: STAGE_TONE[stage] }} />
              {t(STAGE_KEY[stage])}
              <span className="nums opacity-70">{count}</span>
            </button>
          );
        })}
      </div>

      <div
        ref={strip}
        className="flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none]"
      >
        {stages.map((stage) => {
          const column = cards.filter((card) => card.stage === stage);
          return (
            <section
              key={stage}
              aria-label={t(STAGE_KEY[stage])}
              className="w-full shrink-0 snap-center px-4"
            >
              {column.length === 0 ? (
                <p className="text-muted-foreground rounded-xl border border-dashed px-4 py-8 text-center text-[13px]">
                  {t("board.mobile.emptyStage", { stage: t(STAGE_KEY[stage]) })}
                </p>
              ) : (
                <ul className="bg-card divide-y overflow-hidden rounded-xl border">
                  {column.map((card) => (
                    <li key={card.id} className="flex items-center">
                      <Link
                        href={`/applications/${card.id}`}
                        className="flex min-h-14 min-w-0 flex-1 flex-col justify-center px-3.5 py-2.5"
                      >
                        <span className="truncate text-[15px] font-medium">{card.company}</span>
                        <span className="text-muted-foreground truncate text-[12.5px]">
                          {card.roleTitle}
                          {card.followUp && (
                            <span className={cn(card.followUpOverdue && "text-destructive font-medium")}>
                              {" "}
                              · {t("board.mobile.followUp", { when: card.followUp })}
                            </span>
                          )}
                        </span>
                      </Link>
                      <button
                        type="button"
                        onClick={() => setMoving(card)}
                        className="text-muted-foreground flex h-14 w-12 shrink-0 items-center justify-center"
                        aria-label={t("board.mobile.move", { company: card.company })}
                      >
                        <ArrowRightIcon className="size-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>

      {/* Quick capture: the same paste box as Today, a thumb away. */}
      <Button
        className="fixed right-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-30 size-14 rounded-full shadow-lg md:hidden"
        onClick={() => setCapture(true)}
        aria-label={t("board.mobile.captureAria")}
      >
        <PlusIcon className="size-6" />
      </Button>

      <Sheet open={capture} onOpenChange={setCapture}>
        <SheetContent side="bottom" className="gap-3 p-4">
          <SheetTitle className="text-[15px] font-semibold">{t("board.mobile.capture")}</SheetTitle>
          <SheetDescription className="text-muted-foreground text-[13px]">
            {t("board.mobile.captureHint")}
          </SheetDescription>
          <QuickLog hasApplications={hasApplications} />
        </SheetContent>
      </Sheet>

      <Sheet open={moving !== null} onOpenChange={(open) => !open && setMoving(null)}>
        <SheetContent side="bottom" className="gap-2 p-4">
          <SheetTitle className="text-[15px] font-semibold">
            {t("board.mobile.move", { company: moving?.company ?? "" })}
          </SheetTitle>
          <SheetDescription className="text-muted-foreground text-[13px]">
            {t("board.mobile.moveHint", { role: moving?.roleTitle ?? "" })}
          </SheetDescription>
          <div className="grid gap-1.5">
            {MOVE_TO.map((stage) => (
              <Button
                key={stage}
                variant={moving?.stage === stage ? "secondary" : "outline"}
                className="h-12 justify-start text-[14px]"
                disabled={pending || moving?.stage === stage}
                onClick={() => moving && move(moving, stage)}
              >
                <span className="size-2.5 rounded-full" style={{ background: STAGE_TONE[stage] }} />
                {t(STAGE_KEY[stage])}
                {moving?.stage === stage && <span className="text-muted-foreground ml-auto text-[12px]">{t("board.mobile.hereNow")}</span>}
              </Button>
            ))}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
