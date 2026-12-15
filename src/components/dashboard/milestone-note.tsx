"use client";

import { useEffect, useState } from "react";
import { XIcon } from "lucide-react";
import type { Milestone } from "@/lib/milestones";

const KEY = "hired:milestones-seen";

/**
 * One quiet line when the search passes a point worth noticing. Dismissing it
 * is a display preference, kept in this browser by the milestone's id, so the
 * next milestone still shows and this one never comes back here. Renders
 * nothing until it has read the browser, so a dismissed note never flashes.
 */
export function MilestoneNote({ milestone }: { milestone: Milestone }) {
  const [seen, setSeen] = useState<string[] | null>(null);
  useEffect(() => {
    try {
      setSeen(JSON.parse(window.localStorage.getItem(KEY) ?? "[]"));
    } catch {
      setSeen([]);
    }
  }, []);
  if (seen === null || seen.includes(milestone.id)) return null;
  const dismiss = () => {
    const next = [...seen, milestone.id].slice(-50);
    setSeen(next);
    try {
      window.localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // A browser that keeps nothing shows the note again next visit; that is all.
    }
  };
  return (
    <div className="text-muted-foreground mt-4 flex items-start gap-3 rounded-lg border border-dashed px-3 py-2 text-[12.5px]">
      <p className="flex-1 leading-relaxed">{milestone.text}</p>
      <button
        type="button"
        onClick={dismiss}
        className="hover:text-foreground -m-1 shrink-0 p-1"
        aria-label="Hide this note"
        title="Hide this note"
      >
        <XIcon className="size-3.5" />
      </button>
    </div>
  );
}
