"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence, type PanInfo } from "framer-motion";
import { ArrowRightIcon, CheckIcon, ClockIcon, InboxIcon, MessageSquareIcon, XIcon } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  acceptProposalAction,
  dismissProposalAction,
  logContactFollowUpAction,
  logFollowUpAction,
  snoozeContactFollowUpAction,
  snoozeFollowUpAction,
  triageFeedAction,
} from "@/server/actions";
import { markMailReadAction } from "@/server/actions-career";
import { useAsk } from "@/components/assistant/ask";
import type { InboxItem } from "@/lib/data/inbox";
import { cn } from "@/lib/utils";

/** What crosses the server boundary: dates as text, the rest as is. */
export type InboxRow = Omit<InboxItem, "dueAt"> & { due: string };

/** How far a row has to travel before letting go counts as a swipe. */
const SWIPE = 96;

/**
 * Everything waiting on you, in one list you can clear with one hand.
 *
 * The order and the verbs come from src/lib/data/inbox.ts, which is also what
 * list_follow_ups returns with `inbox: true`, so an assistant walking the
 * queue and a person working it here see the same thing in the same order.
 *
 * Three ways to work it, all the same two verbs. Buttons on every row. On a
 * phone, swipe right for the primary verb and left to dismiss or snooze. On a
 * keyboard, j and k move between rows (the app-wide list keys), `a` does the
 * primary verb and `x` dismisses. A drafted message never clears by swipe or
 * key: it opens, because it is going to somebody with your name on it.
 */
export function ActionInbox({ rows }: { rows: InboxRow[] }) {
  const router = useRouter();
  const ask = useAsk();
  const [gone, setGone] = useState<string[]>([]);
  const [, start] = useTransition();
  const visible = rows.filter((row) => !gone.includes(row.key));

  const act = (row: InboxRow, which: "primary" | "dismiss") => {
    const verb = which === "primary" ? row.primary.verb : row.dismiss?.verb;
    if (!verb) return;
    if (verb === "review") {
      router.push(row.href);
      return;
    }
    if (verb === "ask") {
      // The reading is the assistant's; the row clears when it opens the thread.
      ask(row.ask);
      return;
    }
    setGone((current) => [...current, row.key]);
    start(async () => {
      try {
        if (row.kind === "proposal") {
          if (verb === "accept") await acceptProposalAction(row.id);
          else await dismissProposalAction(row.id);
        } else if (row.kind === "follow_up") {
          if (verb === "log") await logFollowUpAction(row.id);
          else await snoozeFollowUpAction(row.id, 3);
        } else if (row.kind === "contact_ping") {
          if (verb === "log") await logContactFollowUpAction(row.id);
          else await snoozeContactFollowUpAction(row.id, 3);
        } else if (row.kind === "mail") {
          await markMailReadAction([row.id]);
        } else if (row.kind === "feed") {
          await triageFeedAction([row.id], verb === "capture" ? "capture" : "dismiss");
        }
        toast.success(
          verb === "capture"
            ? "On your board, in the wishlist"
            : verb === "accept"
            ? "Accepted"
            : verb === "log"
              ? "Logged, next one scheduled"
              : verb === "snooze"
                ? "Snoozed three days"
                : row.kind === "mail"
                  ? "Off your reading list. Nothing changed in your mailbox."
                  : "Dismissed",
        );
        router.refresh();
      } catch (error) {
        setGone((current) => current.filter((key) => key !== row.key));
        toast.error(error instanceof Error ? error.message : "That did not go through.");
      }
    });
  };

  const onKey = (row: InboxRow) => (event: React.KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "a" || event.key === "e") {
      event.preventDefault();
      if (row.primary.verb !== "review") act(row, "primary");
    } else if (event.key === "x") {
      event.preventDefault();
      act(row, "dismiss");
    }
  };

  const overdue = visible.filter((row) => row.overdue).length;

  return (
    <Card className="mt-4" id="inbox">
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle className="flex items-center gap-2 text-[15px]">
          <InboxIcon className="text-muted-foreground size-4" />
          Inbox
          {visible.length > 0 && (
            <span className="text-muted-foreground nums text-[13px] font-normal">{visible.length}</span>
          )}
        </CardTitle>
        <div className="flex items-center gap-3">
          {overdue > 0 && (
            <span className="text-destructive nums text-[12px] font-medium">{overdue} overdue</span>
          )}
          <span className="text-faint hidden text-[11.5px] md:inline">
            j k to move · a to do · x to dismiss
          </span>
        </div>
      </CardHeader>
      <CardContent className="px-0">
        {visible.length === 0 ? (
          <p className="text-muted-foreground px-6 pb-2 text-[13px]">
            Nothing is waiting on you this week. Follow-ups, drafted messages, offer deadlines, mail
            that needs reading and anything your assistant proposes land here.
          </p>
        ) : (
          <ul className="divide-y overflow-hidden">
            <AnimatePresence initial={false}>
              {visible.map((row) => (
                <motion.li
                  key={row.key}
                  layout
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0, height: 0 }}
                  className="relative"
                >
                  {/* What a swipe will do, revealed under the row as it moves. */}
                  <div className="absolute inset-0 flex items-center justify-between px-5 text-[12px] font-medium">
                    <span className="text-[var(--success)]">
                      {row.primary.verb !== "review" && row.primary.verb !== "ask" && row.primary.label}
                    </span>
                    <span className="text-muted-foreground">{row.dismiss?.label}</span>
                  </div>
                  <motion.div
                    drag={row.primary.verb === "review" && !row.dismiss ? false : "x"}
                    dragConstraints={{ left: 0, right: 0 }}
                    dragElastic={0.6}
                    dragSnapToOrigin
                    onDragEnd={(_, info: PanInfo) => {
                      if (info.offset.x > SWIPE && row.primary.verb !== "review" && row.primary.verb !== "ask")
                        act(row, "primary");
                      else if (info.offset.x < -SWIPE && row.dismiss) act(row, "dismiss");
                    }}
                    className="bg-card relative flex items-start gap-3 px-6 py-3 touch-pan-y"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <Badge variant="secondary" className="text-[10.5px]">
                          {row.label}
                        </Badge>
                        {row.due && (
                          <span
                            className={cn(
                              "nums text-[11.5px]",
                              row.overdue ? "text-destructive font-medium" : "text-muted-foreground",
                            )}
                          >
                            {row.due}
                          </span>
                        )}
                      </div>
                      <Link
                        href={row.href}
                        // A matched job opens the posting itself, on its board.
                        {...(row.href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}
                        data-nav-item
                        onKeyDown={onKey(row)}
                        className="mt-1 block text-[13.5px] leading-snug font-medium outline-none hover:underline focus-visible:underline"
                      >
                        {row.title}
                      </Link>
                      {row.detail && (
                        <div className="text-muted-foreground truncate text-[12px]">{row.detail}</div>
                      )}
                      {row.evidence && (
                        <blockquote className="text-muted-foreground mt-1 line-clamp-2 border-l-2 pl-2 text-[12px] italic">
                          {row.evidence}
                        </blockquote>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {row.primary.verb === "review" ? (
                        <Button asChild variant="outline" size="xs">
                          <Link href={row.href}>
                            {row.primary.label} <ArrowRightIcon className="size-3" />
                          </Link>
                        </Button>
                      ) : (
                        <Button
                          variant="outline"
                          size="xs"
                          onClick={() => act(row, "primary")}
                          aria-label={`${row.primary.label}: ${row.title}`}
                        >
                          {row.primary.verb === "ask" ? (
                            <MessageSquareIcon className="size-3" />
                          ) : (
                            <CheckIcon className="size-3" />
                          )}
                          <span className="hidden sm:inline">{row.primary.label}</span>
                        </Button>
                      )}
                      {row.dismiss && (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="text-muted-foreground"
                          onClick={() => act(row, "dismiss")}
                          aria-label={`${row.dismiss.label}: ${row.title}`}
                          title={row.dismiss.label}
                        >
                          {row.dismiss.verb === "snooze" ? <ClockIcon /> : <XIcon />}
                        </Button>
                      )}
                    </div>
                  </motion.div>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
