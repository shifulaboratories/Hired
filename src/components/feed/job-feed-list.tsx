"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  BookmarkIcon,
  ExternalLinkIcon,
  PlusIcon,
  RadarIcon,
  XIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { triageFeedAction } from "@/server/actions";

export type FeedRow = {
  id: string;
  title: string;
  company: string;
  location: string;
  url: string;
  score: number;
  /** The one reason worth a line. The rest are list_job_feed's to give. */
  reason: string;
  pay: string;
  belowFloor: boolean;
  /** A few posting terms Me never mentions, as a prompt to look. */
  missing: string[];
};

/**
 * The feed's rows and their three buttons: put it on the board, keep it for
 * later, or not for me. Nothing reaches the pipeline without the first one.
 */
export function JobFeedList({
  rows,
  total,
  note,
}: {
  rows: FeedRow[];
  total: number;
  note: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [, start] = useTransition();

  const act = (id: string, action: "capture" | "save" | "dismiss") => {
    setBusy(id);
    start(async () => {
      try {
        const result = await triageFeedAction([id], action);
        if (action === "capture") {
          toast.success(
            result.linked.length > 0
              ? "Already on your board, linked."
              : "On your board, in the wishlist.",
          );
        }
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Could not do that.",
        );
      } finally {
        setBusy(null);
        router.refresh();
      }
    });
  };

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
        <CardTitle className="flex items-center gap-2 text-[15px]">
          <RadarIcon className="text-muted-foreground size-4" />
          New matches
          {total > 0 && (
            <span className="text-faint nums text-[11px] font-normal">
              {total}
            </span>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {rows.length === 0 && (
          <p className="text-muted-foreground text-[13px]">{note}</p>
        )}
        {rows.map((row) => (
          <div
            key={row.id}
            className="border-border/70 flex items-start gap-3 rounded-md border px-3 py-2.5"
          >
            <div
              className="nums bg-muted text-foreground mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md text-[12px] font-medium"
              title="Fit out of 100: title, place and pay against your plan, and how much of the posting's wording is already in Me"
            >
              {row.score}
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <a
                  href={row.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[13px] font-medium hover:underline"
                >
                  {row.title}
                  <ExternalLinkIcon className="text-faint ml-1 inline size-3" />
                </a>
                {row.belowFloor && (
                  <Badge variant="outline" className="text-[10px]">
                    Below your floor
                  </Badge>
                )}
              </div>
              <p className="text-muted-foreground text-[12px]">
                {[row.company, row.location, row.pay]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {row.reason && (
                <p className="text-faint text-[11px]">{row.reason}</p>
              )}
              {row.missing.length > 0 && (
                <p className="text-faint text-[11px]">
                  Not in Me yet: {row.missing.join(", ")}
                </p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <Button
                size="icon-sm"
                variant="ghost"
                className="text-muted-foreground hover:text-[var(--success)]"
                disabled={busy !== null}
                aria-label="Put it on the board"
                title="Put it on the board"
                onClick={() => act(row.id, "capture")}
              >
                <PlusIcon />
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                className="text-muted-foreground"
                disabled={busy !== null}
                aria-label="Keep for later"
                title="Keep for later"
                onClick={() => act(row.id, "save")}
              >
                <BookmarkIcon />
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                className="text-faint hover:text-destructive"
                disabled={busy !== null}
                aria-label="Not for me"
                title="Not for me"
                onClick={() => act(row.id, "dismiss")}
              >
                <XIcon />
              </Button>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
