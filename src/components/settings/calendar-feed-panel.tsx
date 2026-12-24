"use client";

import { useState, useTransition } from "react";
import { CalendarDaysIcon, CheckIcon, CopyIcon, LoaderCircleIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { mintCalendarFeedAction, revokeCalendarFeedAction } from "@/server/actions-mcp";
import { copyText } from "@/lib/copy-text";

export type CalendarFeedProps = {
  exists: boolean;
  url: string;
  webcal: string;
  lastUsedAt: string | null;
  note: string;
};

/**
 * The calendar feed: a private address a calendar app subscribes to, so
 * interviews, follow-ups, due tasks and offer deadlines show up where the
 * person already looks. The same mint, rotate and revoke as the capture link,
 * and the same tools (get_capture_link and set_capture_link with `calendar`).
 */
export function CalendarFeedPanel({ initial }: { initial: CalendarFeedProps }) {
  const [feed, setFeed] = useState(initial);
  const [pending, startTransition] = useTransition();
  const [copied, setCopied] = useState(false);

  const mint = (rotating: boolean) =>
    startTransition(async () => {
      try {
        const next = await mintCalendarFeedAction();
        setFeed({ ...next, lastUsedAt: next.lastUsedAt ? new Date(next.lastUsedAt).toISOString() : null });
        toast.success(rotating ? "Rotated — calendars on the old address stop updating" : "Calendar feed is on");
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Could not do that.");
      }
    });

  const revoke = () =>
    startTransition(async () => {
      try {
        await revokeCalendarFeedAction();
        setFeed({ exists: false, url: "", webcal: "", lastUsedAt: null, note: "" });
        toast.success("Revoked");
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Could not do that.");
      }
    });

  return (
    <section className="space-y-2 rounded-xl border px-4 py-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarDaysIcon className="text-muted-foreground size-4" />
          <p className="text-[13.5px] font-medium">Calendar feed</p>
        </div>
        {feed.exists ? (
          <div className="flex items-center gap-1.5">
            <Button variant="ghost" size="xs" disabled={pending} onClick={() => mint(true)}>
              Rotate
            </Button>
            <Button
              variant="ghost"
              size="xs"
              className="text-muted-foreground hover:text-destructive"
              disabled={pending}
              onClick={revoke}
            >
              Revoke
            </Button>
          </div>
        ) : (
          <Button variant="outline" size="sm" disabled={pending} onClick={() => mint(false)}>
            {pending && <LoaderCircleIcon className="animate-spin" />}
            Turn it on
          </Button>
        )}
      </div>
      <p className="text-muted-foreground text-[13px]">
        Your interviews, follow-up dates, due tasks and offer deadlines in the calendar you
        already use. Subscribe to the address in Google Calendar (Other calendars, From URL),
        Apple Calendar or Outlook. It only shows titles and dates, but anyone with the address can
        see them, so treat it like a password.
      </p>
      {feed.exists &&
        (feed.note ? (
          <p className="text-faint text-[12px]">{feed.note}</p>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <code className="text-faint min-w-0 flex-1 truncate text-[12px]">{feed.url}</code>
              <Button
                variant="ghost"
                size="xs"
                onClick={async () => {
                  await copyText(feed.url);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >
                {copied ? <CheckIcon /> : <CopyIcon />}
                Copy URL
              </Button>
              <Button variant="ghost" size="xs" asChild>
                <a href={feed.webcal}>Open in calendar app</a>
              </Button>
            </div>
            <p className="text-faint text-[12px]">
              {feed.lastUsedAt
                ? `Last fetched ${new Date(feed.lastUsedAt).toLocaleString()}`
                : "No calendar has fetched it yet. Most check every few hours."}
            </p>
          </>
        ))}
    </section>
  );
}
