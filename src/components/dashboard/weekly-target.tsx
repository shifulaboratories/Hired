"use client";

import { useEffect, useState } from "react";
import { TargetIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/** Kept in this browser: a target is how you like Today to look, not career data. */
const KEY = "hired:weekly-target";
const CHOICES = [3, 5, 10, 15];

/**
 * An opt-in number of applications for the week, with progress.
 *
 * Off until somebody asks for it, and gentle when on: it counts up, never
 * down, there is no streak to break, and a week that misses simply starts
 * again on Monday. The count is applications with an applied date since
 * Monday morning where the reader is, so a job that was rejected on Thursday
 * still counts for the effort on Monday.
 */
export function WeeklyTarget({ sent }: { sent: number }) {
  const [target, setTarget] = useState<number | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const saved = Number(window.localStorage.getItem(KEY));
    setTarget(Number.isFinite(saved) && saved > 0 ? saved : null);
    setReady(true);
  }, []);

  const choose = (value: number | null) => {
    setTarget(value);
    try {
      if (value) window.localStorage.setItem(KEY, String(value));
      else window.localStorage.removeItem(KEY);
    } catch {
      // Private mode: it lasts as long as the tab.
    }
  };

  if (!ready) return null;

  const picker = (
    <div className="space-y-2">
      <p className="text-[13px] font-medium">Applications a week</p>
      <p className="text-muted-foreground text-[12px]">
        A number to aim for, counted from Monday. Nothing happens if you miss it.
      </p>
      <div className="flex gap-1.5">
        {CHOICES.map((value) => (
          <Button
            key={value}
            size="xs"
            variant={target === value ? "default" : "outline"}
            onClick={() => choose(value)}
          >
            {value}
          </Button>
        ))}
      </div>
      {target && (
        <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={() => choose(null)}>
          <XIcon /> Turn it off
        </Button>
      )}
    </div>
  );

  if (!target) {
    return (
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="xs" className="text-muted-foreground">
            <TargetIcon /> Set a weekly target
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-64">
          {picker}
        </PopoverContent>
      </Popover>
    );
  }

  const done = Math.min(sent, target);
  const met = sent >= target;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="bg-card shadow-hairline hover:bg-accent/40 flex items-center gap-3 rounded-lg px-3 py-1.5 text-left transition-colors"
          aria-label={`${sent} of ${target} applications this week. Change the target`}
        >
          <TargetIcon className={cn("size-4", met ? "text-success" : "text-muted-foreground")} />
          <span className="text-[12.5px]">
            <span className="nums font-medium">{sent}</span>
            <span className="text-muted-foreground"> of {target} this week</span>
          </span>
          <span className="flex gap-0.5" aria-hidden>
            {Array.from({ length: Math.min(target, 15) }, (_, index) => (
              <span
                key={index}
                className={cn("h-1.5 w-2.5 rounded-full", index < done ? "bg-success" : "bg-muted-foreground/25")}
              />
            ))}
          </span>
          {met && <span className="text-success text-[12px]">Done for the week</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64">
        {picker}
      </PopoverContent>
    </Popover>
  );
}
