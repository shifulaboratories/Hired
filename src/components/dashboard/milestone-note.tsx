"use client";

import { useEffect, useState } from "react";
import { XIcon } from "lucide-react";
import type { Milestone } from "@/lib/milestones";
import { useT } from "@/components/locale";
import type { Translate } from "@/lib/i18n";

const KEY = "hired:milestones-seen";

/**
 * One quiet line when the search passes a point worth noticing. Dismissing it
 * is a display preference, kept in this browser by the milestone's id, so the
 * next milestone still shows and this one never comes back here. Renders
 * nothing until it has read the browser, so a dismissed note never flashes.
 */
/**
 * The note in the reader's language. src/lib/milestones.ts writes it in
 * English and is pure, so the words are rebuilt here from the id; `interviews`
 * tells apart the two notes that share an `applied-N` id. Anything this does
 * not recognise falls back to the English text.
 */
function milestoneText(milestone: Milestone, interviews: number, t: Translate): string {
  const [kind, raw] = milestone.id.split("-");
  const count = Number(raw);
  if (milestone.id === "accepted") return t("today.milestone.accepted");
  if (milestone.id === "offer-1") return t("today.milestone.offer1");
  if (kind === "offer" && count > 1) return t("today.milestone.offers", { count });
  if (milestone.id === "interview-1") return t("today.milestone.interview1");
  if (milestone.id === "interview-10") return t("today.milestone.interview10");
  if (milestone.id === "applied-1") return t("today.milestone.applied1");
  if (kind === "applied" && count > 1)
    return interviews === 0
      ? t("today.milestone.appliedNoInterview", { count })
      : t("today.milestone.applied", { count });
  return milestone.text;
}

export function MilestoneNote({ milestone, interviews }: { milestone: Milestone; interviews: number }) {
  const t = useT();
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
      <p className="flex-1 leading-relaxed">{milestoneText(milestone, interviews, t)}</p>
      <button
        type="button"
        onClick={dismiss}
        className="hover:text-foreground -m-1 shrink-0 p-1"
        aria-label={t("today.milestone.hide")}
        title={t("today.milestone.hide")}
      >
        <XIcon className="size-3.5" />
      </button>
    </div>
  );
}
