"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { AnimatePresence, motion } from "framer-motion";
import {
  BuildingIcon,
  HandshakeIcon,
  CalendarClockIcon,
  ChevronsLeftRightIcon,
  ChevronsRightLeftIcon,
  FileTextIcon,
  MapPinIcon,
  MessageSquareIcon,
  MoonIcon,
} from "lucide-react";
import { toast } from "sonner";
import type { Stage } from "@prisma/client";
import { BOARD_STAGES, STAGE_KEY, STAGE_TONE, TERMINAL_STAGES } from "@/lib/stages";
import { useT } from "@/components/locale";
import { SHOW_QUIET_AFTER, STALE_AFTER, hasGoneQuiet } from "@/lib/quiet";
import { ApplicationActions } from "@/components/pipeline/application-actions";
import { MoveCardContext } from "@/components/pipeline/move-card";
import { CompanyAvatar } from "@/components/pipeline/company-avatar";
import { TagChip } from "@/components/tags/tag-chip";
import { formatMoney } from "@/components/pipeline/offer-card";
import { useOpenApplication } from "@/components/pipeline/application-panel";
import { chaseLabel, cn, describeAdded } from "@/lib/utils";
import { useViewerZone } from "@/components/viewer-zone";
import { logFollowUpAction, moveStageAction } from "@/server/actions";
import { closeAsGhostedAction, readinessAction, restoreStagesAction } from "@/server/actions-qol";
import { useMoveCard } from "@/components/pipeline/move-card";
import {
  READINESS_LABEL,
  nextStep,
  readinessSummary,
  type NextStep,
  type Readiness,
} from "@/lib/next-step";
import { useRouter } from "next/navigation";

/** Which columns you have folded away. A preference, not a filter. */
const COLLAPSED_KEY = "hired:board-collapsed";

export type Card = {
  id: string;
  company: string;
  roleTitle: string;
  stage: Stage;
  location: string;
  salaryRange: string;
  /**
   * What they actually offered, once somebody has. Replaces the advertised
   * range on the card when it exists: a real number beats a posting's range,
   * and showing both would make the card ask you which one is true.
   */
  offer: { total: number; currency: string } | null;
  nextFollowUpAt: string | null;
  /** When it was sent, or tracked if it never was. For the next-step line. */
  appliedAt: string | null;
  resumeName: string | null;
  activityCount: number;
  /** Days since anything at all happened here. */
  quietDays: number;
  /** The posting, for the card's own actions. Empty when there never was one. */
  jobUrl: string;
  /** Null when logos are off, or no domain could be worked out. */
  domain: string | null;
  /** Off by default on a card: a board is scanned, not read. */
  tags: { id: string; name: string; color: string }[];
  /**
   * Set for a moment after a drop into a new column, so the card glows once in
   * its new stage's colour and you can see where it landed. Client-only.
   */
  landed?: boolean;
};

/**
 * Which optional fields a card draws, as context rather than a prop.
 *
 * A card is four components deep — board, column, draggable, card — and
 * threading a set through all four to be read only at the bottom is four
 * signatures changed for one value that never varies within a render.
 */
const VisibleFields = createContext<Set<string>>(new Set());
const useVisibleFields = () => useContext(VisibleFields);

/**
 * The four readiness dots per card, loaded after the board paints so the
 * board's own query stays as narrow as it is. Empty until they arrive, and a
 * card with no entry simply draws no dots.
 */
const ReadinessMap = createContext<Record<string, Readiness>>({});

export function PipelineBoard({
  open,
  closed,
  // Which columns to draw. Filtering to one stage should show that column on
  // its own rather than five empty ones beside it.
  columns = BOARD_STAGES,
  fields,
}: {
  open: Card[];
  closed: Card[];
  columns?: Stage[];
  /** What each card shows. Every key of BOARD_FIELDS that is turned on. */
  fields: string[];
}) {
  const t = useT();
  const shows = useMemo(() => new Set(fields), [fields]);
  const openPanel = useOpenApplication();
  const dndId = useId();
  const [cards, setCards] = useState(open);
  // The undo in a toast fires long after the render that made it, so it reads
  // the cards as they are now rather than as they were when the toast opened.
  const cardsRef = useRef(cards);
  cardsRef.current = cards;
  const [dragging, setDragging] = useState<Card | null>(null);
  const [, startTransition] = useTransition();
  // Mouse and touch are separated deliberately. One PointerSensor covered both,
  // and on a phone every gesture is a pointer gesture: a 6px movement is the
  // start of a scroll far more often than the start of a drag, so the board
  // grabbed a card whenever you tried to scroll past it and the column could
  // not be scrolled at all. Touch now needs a 220ms hold before a card moves,
  // which is the gesture a person already expects for "pick this up", and a
  // swipe below that threshold scrolls the way it should. Tapping a card still
  // opens the panel, where the stage Select moves it without any dragging.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
  );

  // Which stages are folded to a spine. Kept in localStorage rather than the
  // URL: it is how you like to look at the board, not what you are looking at,
  // so it should survive a navigation and should not travel in a shared link.
  // Read after mount so the server and the first client render agree.
  const [collapsed, setCollapsed] = useState<Set<Stage>>(new Set());
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(COLLAPSED_KEY);
      if (saved) setCollapsed(new Set(JSON.parse(saved) as Stage[]));
    } catch {
      // A malformed or unreadable value just means no collapsed columns.
    }
  }, []);

  const toggleColumn = (stage: Stage) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(stage)) next.delete(stage);
      else next.add(stage);
      try {
        window.localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]));
      } catch {
        // Private mode: the preference just does not persist.
      }
      return next;
    });

  // Re-seed when the filter changes: `open` is a prop, and useState only reads
  // its initial value, so without this the board keeps showing the last cut.
  const [seed, setSeed] = useState(open);
  if (seed !== open) {
    setSeed(open);
    setCards(open);
  }

  const [readiness, setReadiness] = useState<Record<string, Readiness>>({});
  const readinessIds = useMemo(() => open.map((card) => card.id).join(","), [open]);
  useEffect(() => {
    if (!shows.has("readiness") || !readinessIds) return;
    let live = true;
    readinessAction(readinessIds.split(","))
      .then((found) => {
        if (live) setReadiness(found);
      })
      .catch(() => {
        // Dots are a nicety; a failed read leaves the cards as they were.
      });
    return () => {
      live = false;
    };
  }, [readinessIds, shows]);

  // A screen reader hears where a card went, not just that something moved.
  const [announcement, setAnnouncement] = useState("");

  const byStage = useMemo(() => {
    const map = new Map<Stage, Card[]>();
    for (const stage of columns) map.set(stage, []);
    for (const card of cards) map.get(card.stage)?.push(card);
    return map;
  }, [cards, columns]);

  const onDragStart = (event: DragStartEvent) => {
    setDragging(cards.find((card) => card.id === event.active.id) ?? null);
  };

  const onDragEnd = (event: DragEndEvent) => {
    setDragging(null);
    const target = event.over?.id as Stage | undefined;
    if (!target) return;
    moveCard(String(event.active.id), target);
  };

  // One move, for a drop and for the card's Move to menu alike.
  const moveCard = (id: string, target: Stage, options?: { quiet?: boolean }) => {
    const card = cardsRef.current.find((item) => item.id === id);
    if (!card || card.stage === target) return;

    const stageName = t(STAGE_KEY[target]);
    setAnnouncement(t("board.card.movedTo", { company: card.company, stage: stageName }));
    // Optimistic: the card lands where you dropped it before the server replies.
    setCards((prev) =>
      prev.map((item) => (item.id === id ? { ...item, stage: target, landed: true } : item)),
    );
    window.setTimeout(() => {
      setCards((prev) => prev.map((item) => (item.id === id ? { ...item, landed: false } : item)));
    }, 900);
    startTransition(async () => {
      try {
        if (options?.quiet) {
          await moveStageAction(id, target);
          toast.success(t("board.card.backIn", { company: card.company, stage: stageName }));
          return;
        }
        const { addedTasks } = await moveStageAction(id, target);
        toast.success(t("board.card.moved", { company: card.company, stage: stageName }), {
          description: describeAdded(addedTasks, t),
          duration: 8000,
          // Back where it was. Checklist tasks the move added stay on the list:
          // they are rows somebody may already have ticked.
          action: { label: t("common.undo"), onClick: () => moveCard(id, card.stage, { quiet: true }) },
        });
      } catch {
        setCards((prev) =>
          prev.map((item) => (item.id === id ? { ...item, stage: card.stage } : item)),
        );
        toast.error(t("board.card.moveFailed"));
      }
    });
  };

  return (
    <MoveCardContext.Provider value={moveCard}>
    <VisibleFields.Provider value={shows}>
    <ReadinessMap.Provider value={readiness}>
    <div className="space-y-8">
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
      {/* A stable id, from useId, so the server and the browser name the
          drag instructions the same: dnd-kit's own counter differs between
          the two and every card failed hydration on its aria-describedby. */}
      <DndContext
        id={dndId}
        sensors={sensors}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragging(null)}
      >
        {columns.length > 0 && (
          <div className="no-scrollbar group/board -mx-4 flex gap-3 overflow-x-auto px-4 pb-2 md:-mx-8 md:px-8">
            {columns.map((stage) => (
              <Column
                key={stage}
                stage={stage}
                cards={byStage.get(stage) ?? []}
                collapsed={collapsed.has(stage)}
                onToggle={() => toggleColumn(stage)}
              />
            ))}
          </div>
        )}

        <DragOverlay dropAnimation={{ duration: 220, easing: "cubic-bezier(0.16,1,0.3,1)" }}>
          {dragging && (
            <div className="w-[15.5rem] rotate-2 opacity-95">
              <ApplicationCard card={dragging} overlay />
            </div>
          )}
        </DragOverlay>
      </DndContext>

      {closed.length > 0 && (
        <section>
          <h2 className="text-muted-foreground mb-3 text-[11px] font-semibold tracking-[0.14em] uppercase">
            {t("board.closed", { count: closed.length })}
          </h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {closed.map((card) => (
              <Link
                key={card.id}
                href={`/applications/${card.id}`}
                onClick={(event) => {
                  if (!openPanel || event.metaKey || event.ctrlKey || event.shiftKey) return;
                  event.preventDefault();
                  openPanel(card.id);
                }}
              >
                <div className="bg-card shadow-hairline hover:bg-accent/40 flex items-center gap-2.5 rounded-card px-3 py-2 transition-colors duration-150">
                  <CompanyAvatar name={card.company} domain={card.domain} size={24} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium">{card.company}</div>
                    <div className="text-faint truncate text-[12px]">{card.roleTitle}</div>
                  </div>
                  <span
                    className="stage-chip shrink-0 rounded-chip px-1.5 py-0.5 text-[11px] font-medium"
                    style={{ ["--tone" as string]: STAGE_TONE[card.stage] }}
                  >
                    {t(STAGE_KEY[card.stage])}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
    </ReadinessMap.Provider>
    </VisibleFields.Provider>
    </MoveCardContext.Provider>
  );
}

function Column({
  stage,
  cards,
  collapsed,
  onToggle,
}: {
  stage: Stage;
  cards: Card[];
  collapsed: boolean;
  onToggle: () => void;
}) {
  const t = useT();
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  const stageName = t(STAGE_KEY[stage]);

  // A collapsed column is still a drop target — the reason to collapse a stage
  // is that you are not working it, not that nothing may ever land there, and
  // a card dragged onto the spine should go in rather than snap back.
  if (collapsed) {
    return (
      <div
        ref={setNodeRef}
        className={cn(
          "flex w-11 shrink-0 flex-col items-center gap-2 rounded-xl py-2 transition-colors duration-200",
          isOver ? "bg-primary-tint shadow-[0_0_0_1px_var(--primary)]" : "bg-canvas shadow-hairline",
        )}
      >
        <button
          onClick={onToggle}
          aria-label={t("board.expand", { stage: stageName })}
          className="text-muted-foreground hover:text-foreground touch-target"
        >
          <ChevronsLeftRightIcon className="size-3.5" />
        </button>
        <span className="text-faint meta text-[12px]">{cards.length}</span>
        <span
          className="text-[12px] font-semibold whitespace-nowrap [writing-mode:vertical-rl]"
          style={{ color: STAGE_TONE[stage] }}
        >
          {stageName}
        </span>
      </div>
    );
  }

  return (
    <div className="flex w-[16rem] shrink-0 flex-col">
      <div className="mb-2.5 flex items-center gap-2 px-1">
        <span
          className="stage-chip rounded-chip px-1.5 py-0.5 text-[12px] font-semibold"
          style={{ ["--tone" as string]: STAGE_TONE[stage] }}
        >
          {stageName}
        </span>
        <span className="text-faint meta text-[12px]">{cards.length}</span>
        <button
          onClick={onToggle}
          aria-label={t("board.collapse", { stage: stageName })}
          className="text-faint hover:text-foreground touch-target ml-auto opacity-0 transition-opacity group-hover/board:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
        >
          <ChevronsRightLeftIcon className="size-3.5" />
        </button>
      </div>

      <div
        ref={setNodeRef}
        className={cn(
          "bg-canvas flex min-h-[11rem] flex-1 flex-col gap-2 rounded-xl p-2 transition-[background-color,box-shadow] duration-200 ease-[var(--ease-settle)]",
          isOver ? "bg-primary-tint shadow-[0_0_0_1px_var(--primary)]" : "shadow-hairline",
        )}
      >
        <AnimatePresence initial={false}>
          {cards.map((card) => (
            <DraggableCard key={card.id} card={card} />
          ))}
        </AnimatePresence>

        {cards.length === 0 && (
          <div className="text-faint flex flex-1 items-center justify-center text-[12px]">
            {isOver ? t("board.dropHere") : t("board.emptyColumn")}
          </div>
        )}
      </div>
    </div>
  );
}

function DraggableCard({ card }: { card: Card }) {
  // tabIndex -1 on the draggable, because the card inside it is already a
  // link and therefore already focusable. Without this every card is two tab
  // stops, the outer one announced as a draggable button that no registered
  // sensor can actually drag — the sensors below are mouse and touch only.
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: card.id,
    attributes: { tabIndex: -1 },
  });
  // A drop is followed by a click on the element that was dragged — the
  // browser fires it on the pointerup regardless. Without this guard, filing a
  // card away would then open the panel for it. Armed during the drag, spent
  // on the click that follows, and re-cleared on the next press so a cancelled
  // drag (Escape) cannot leave it swallowing a genuine click later.
  const wasDragged = useRef(false);
  if (isDragging) wasDragged.current = true;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: isDragging ? 0.35 : 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      onPointerDownCapture={() => {
        wasDragged.current = false;
      }}
      // Enter on the card's link synthesizes a click with no pointerdown, so a
      // drag that ended off the card (its click landed elsewhere) would leave
      // the guard armed and eat the next keyboard activation.
      onKeyDownCapture={() => {
        wasDragged.current = false;
      }}
      onClickCapture={(event) => {
        if (!wasDragged.current) return;
        wasDragged.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}
      // touch-none here meant "the browser may not scroll from this element",
      // and since the cards cover the board, that disabled scrolling over the
      // whole thing — vertically as well as sideways. touch-manipulation gives
      // scrolling back and still suppresses double-tap zoom; the TouchSensor's
      // 220ms hold is what distinguishes a drag now, so the browser no longer
      // has to be locked out to make dragging possible. select-none stops the
      // hold from starting a text selection instead of picking the card up.
      // The card is an anchor now, and iOS Safari answers a still ~500ms press
      // on a link with its native preview sheet — which fires touchcancel and
      // kills the drag the 220ms hold just started. touch-callout is the one
      // switch that suppresses it (contextmenu never fires for touch on iOS),
      // and it inherits down to the anchor from here.
      className="touch-manipulation select-none [-webkit-touch-callout:none]"
    >
      <ApplicationCard card={card} />
    </motion.div>
  );
}

function ApplicationCard({ card, overlay = false }: { card: Card; overlay?: boolean }) {
  const zone = useViewerZone();
  const t = useT();
  const shows = useVisibleFields();
  const ready = useContext(ReadinessMap)[card.id];
  const moveCard = useMoveCard();
  const step = shows.has("nextStep")
    ? nextStep({
        stage: card.stage,
        appliedAt: card.appliedAt,
        nextFollowUpAt: card.nextFollowUpAt,
        quietDays: card.quietDays,
        quiet: hasGoneQuiet(card.stage, card.quietDays, TERMINAL_STAGES),
        hasResume: Boolean(card.resumeName),
      }, t)
    : null;
  const overdue = card.nextFollowUpAt ? new Date(card.nextFollowUpAt) < new Date() : false;
  const openPanel = useOpenApplication();

  // The WHOLE card is the way in, not just the company's name. Opening a card
  // is what you do to it far more often than dragging it, so the click target
  // is the full surface: a plain click opens the panel, cmd/ctrl/shift-click
  // opens the page in a new tab, and a press that moves 6px is still a drag —
  // the sensors' activation thresholds are what keep the two gestures apart.
  const className = cn(
    "group bg-card relative block overflow-hidden rounded-card p-3 pr-8 pl-3.5 transition-shadow duration-200 ease-[var(--ease-settle)]",
    // A stripe of the stage's colour down the edge, so a column reads as
    // one thing at a glance and a mis-dropped card is obvious.
    "before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-[var(--tone)]",
    // The link is a transparent overlay, so the focus ring has to be drawn by
    // the card around it or keyboard focus would be invisible.
    "has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-[var(--ring)] has-[a:focus-visible]:outline-none",
    overlay
      ? "shadow-overlay"
      : "shadow-card hover:shadow-raised cursor-pointer active:cursor-grabbing",
    card.landed && "animate-[card-land_0.9s_ease-out]",
  );
  const tone = { ["--tone" as string]: STAGE_TONE[card.stage] };

  const body = (
    <>
      <div className="flex items-start gap-2">
        <CompanyAvatar name={card.company} domain={card.domain} size={26} className="mt-0.5" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold group-hover:underline">
            {card.company}
          </div>
          <div className="text-faint truncate text-[12px]">{card.roleTitle}</div>
        </div>
      </div>

      {((shows.has("location") && card.location) ||
        (shows.has("salary") && (card.offer || card.salaryRange)) ||
        (shows.has("tags") && card.tags.length > 0)) && (
        <div className="text-muted-foreground mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px]">
          {shows.has("location") && card.location && (
            <span className="flex items-center gap-1">
              <MapPinIcon className="size-2.5" />
              {card.location}
            </span>
          )}
          {shows.has("salary") &&
            (card.offer ? (
              <span
                className="nums flex items-center gap-1 font-medium"
                style={{ color: "var(--stage-offer)" }}
              >
                <HandshakeIcon className="size-2.5" />
                {formatMoney(card.offer.total, card.offer.currency)}
              </span>
            ) : (
              card.salaryRange && (
                <span className="flex items-center gap-1">
                  <BuildingIcon className="size-2.5" />
                  {card.salaryRange}
                </span>
              )
            ))}
          {shows.has("tags") &&
            card.tags.map((tag) => <TagChip key={tag.id} tag={tag} className="text-[10.5px]" />)}
        </div>
      )}

      <div className="mt-2.5 flex items-center gap-2">
        {shows.has("followUp") && card.nextFollowUpAt && (
          <span
            className={cn(
              "flex items-center gap-1 text-[11px]",
              overdue ? "text-destructive font-medium" : "text-muted-foreground",
            )}
          >
            <CalendarClockIcon className="size-2.5" />
            {/* Named, the way the side panel names it: a bare "in 4d" next to
                a calendar left you guessing what was in four days. */}
            {chaseLabel(card.nextFollowUpAt, zone, t)}
          </span>
        )}
        {/* How long since anything happened, which is the question the board
            existed to answer and could not. Below a week it is noise, so it
            says nothing; past the stage's own threshold it turns the colour
            of the diagnosis that agrees with it. */}
        {shows.has("quiet") &&
          card.quietDays >= SHOW_QUIET_AFTER &&
          STALE_AFTER[card.stage] !== undefined && (
          <span
            className={cn(
              "flex items-center gap-1 text-[11px]",
              hasGoneQuiet(card.stage, card.quietDays, TERMINAL_STAGES)
                ? "text-[var(--warning)] font-medium"
                : "text-muted-foreground",
            )}
            title={t("board.quietFor", { days: card.quietDays })}
          >
            <MoonIcon className="size-2.5" />
            {t("board.card.quiet", { days: card.quietDays })}
          </span>
          )}
        <div className="text-muted-foreground ml-auto flex items-center gap-2 text-[11px]">
          {shows.has("readiness") && ready && <ReadinessDots readiness={ready} />}
          {shows.has("resume") && card.resumeName && <FileTextIcon className="size-2.5" />}
          {shows.has("activity") && card.activityCount > 0 && (
            <span className="flex items-center gap-0.5">
              <MessageSquareIcon className="size-2.5" />
              {card.activityCount}
            </span>
          )}
        </div>
      </div>
      {step && !overlay && <NextStepLine card={card} step={step} />}
    </>
  );

  // The overlay copy that follows the pointer is decoration, not a control.
  if (overlay) {
    return (
      <div style={tone} className={className}>
        {body}
      </div>
    );
  }

  // The card is a div with a stretched link inside rather than a link wrapping
  // everything, because the actions menu is a button and a button inside an
  // anchor is invalid — the same arrangement the contacts list uses. The
  // overlay keeps the whole surface clickable; the menu is positioned, so it
  // paints above the overlay and stays clickable in its own right.
  return (
    <div style={tone} className={className}>
      <Link
        href={`/applications/${card.id}`}
        // An anchor is natively draggable, and the browser's link-drag would
        // wrestle dnd-kit for the gesture.
        draggable={false}
        data-nav-item
        aria-label={[
          `${card.company}, ${card.roleTitle}`,
          t(STAGE_KEY[card.stage]),
          card.nextFollowUpAt ? chaseLabel(card.nextFollowUpAt, zone, t) : "",
          ready ? readinessSummary(ready, t) : "",
        ]
          .filter(Boolean)
          .join(". ")}
        aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
        // The keyboard's drag: Alt and an arrow moves the card one column,
        // through the same move a drop makes. dnd-kit's own keyboard sensor
        // moves a card by pixels, which on a board of columns means pressing
        // an arrow a dozen times to cross one.
        onKeyDown={(event) => {
          if (!event.altKey || !moveCard) return;
          if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
          const index = BOARD_STAGES.indexOf(card.stage);
          const next = BOARD_STAGES[index + (event.key === "ArrowRight" ? 1 : -1)];
          if (index < 0 || !next) return;
          event.preventDefault();
          moveCard(card.id, next);
        }}
        onClick={(event) => {
          if (!openPanel || event.metaKey || event.ctrlKey || event.shiftKey) return;
          event.preventDefault();
          openPanel(card.id);
        }}
        className="absolute inset-0 z-0"
      />
      <div className="pointer-events-none relative">{body}</div>
      <div className="absolute top-1.5 right-1.5 opacity-0 transition-opacity group-hover:opacity-100 pointer-coarse:opacity-100 focus-within:opacity-100 max-md:opacity-100">
        <ApplicationActions
          application={{
            id: card.id,
            company: card.company,
            roleTitle: card.roleTitle,
            stage: card.stage,
            jobUrl: card.jobUrl,
          }}
        />
      </div>
    </div>
  );
}

/** Four dots: a tailored resume, a letter, a referral asked, a follow-up set. */
function ReadinessDots({ readiness }: { readiness: Readiness }) {
  const t = useT();
  const keys = Object.keys(READINESS_LABEL) as (keyof Readiness)[];
  return (
    <span className="flex items-center gap-0.5" title={readinessSummary(readiness, t)} aria-hidden>
      {keys.map((key) => (
        <span
          key={key}
          className={cn(
            "size-1.5 rounded-full",
            readiness[key] ? "bg-[var(--tone)]" : "bg-muted-foreground/25",
          )}
        />
      ))}
    </span>
  );
}

/**
 * The one thing to do next, in plain words, with the button that does it.
 * The rule is src/lib/next-step.ts; every button goes through a write an
 * assistant can make too.
 */
function NextStepLine({ card, step }: { card: Card; step: NextStep }) {
  const router = useRouter();
  const t = useT();
  const moveCard = useMoveCard();
  const openPanel = useOpenApplication();
  const [busy, start] = useTransition();
  const [done, setDone] = useState<string | null>(null);

  const act = () => {
    switch (step.action) {
      case "apply":
        moveCard?.(card.id, "APPLIED");
        return;
      case "follow_up":
        start(async () => {
          try {
            await logFollowUpAction(card.id);
            setDone(t("board.card.followedUp"));
            router.refresh();
          } catch {
            toast.error(t("board.card.logFailed"));
          }
        });
        return;
      case "ghosted":
        start(async () => {
          try {
            const result = await closeAsGhostedAction([card.id]);
            toast.success(t("board.card.ghosted", { company: card.company }), {
              duration: 8000,
              action: {
                label: t("common.undo"),
                onClick: () => void restoreStagesAction(result.before).then(() => router.refresh()),
              },
            });
            router.refresh();
          } catch {
            toast.error(t("board.card.closeFailed"));
          }
        });
        return;
      case "prep":
        router.push(`/applications/${card.id}/interview`);
        return;
      case "open":
        if (openPanel) openPanel(card.id);
        else router.push(`/applications/${card.id}`);
        return;
    }
  };

  return (
    <div className="relative z-10 mt-2 flex items-center gap-2 border-t pt-2 text-[11.5px]">
      <span className="text-muted-foreground min-w-0 flex-1 leading-snug">{done ?? step.text}</span>
      {step.action && step.cta && !done && (
        <button
          type="button"
          disabled={busy}
          onClick={(event) => {
            event.stopPropagation();
            act();
          }}
          // A press here must not start a drag on the card underneath.
          onMouseDown={(event) => event.stopPropagation()}
          onTouchStart={(event) => event.stopPropagation()}
          className="text-foreground hover:bg-accent pointer-events-auto shrink-0 rounded-md px-1.5 py-0.5 font-medium whitespace-nowrap underline-offset-2 transition-colors disabled:opacity-50"
        >
          {step.cta}
        </button>
      )}
    </div>
  );
}

export { TERMINAL_STAGES };
