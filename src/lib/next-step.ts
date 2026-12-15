/**
 * The one thing to do next on an application, in plain words, and how ready
 * it is to get an answer.
 *
 * Derived from what is already on file — stage, dates, what has been
 * attached — so it needs no new data and no new tool: an assistant gets the
 * same picture from get_application. Pure and import-free so the board (a
 * client component) can run it and tools/rules.test.mjs can pin it.
 *
 * The wording is deliberately gentle. "Applied 9 days ago. Send a short
 * follow-up?" is a suggestion with a button, not a red badge; a search that
 * has gone quiet is normal, and the card's job is to make the next move one
 * click, not to make anybody feel behind.
 *
 * Every function takes an optional `t`: the board passes its translator and
 * gets the reader's language; left off, the English below is what it says.
 */

import type { MessageKey, Translate } from "@/lib/i18n";

export type NextStepAction = "apply" | "follow_up" | "ghosted" | "prep" | "open" | null;

export type NextStepInput = {
  stage: string;
  /** ISO or Date. When they applied, if they said. */
  appliedAt?: Date | string | null;
  createdAt?: Date | string | null;
  nextFollowUpAt?: Date | string | null;
  /** Days since anything at all happened. */
  quietDays: number;
  /** Whether the quiet rule in src/lib/quiet.ts says this stage has gone quiet. */
  quiet: boolean;
  hasResume: boolean;
  now?: Date;
};

export type NextStep = { text: string; action: NextStepAction; cta?: string };

const DAY = 86_400_000;

function daysSince(value: Date | string | null | undefined, now: Date) {
  if (!value) return null;
  const date = typeof value === "string" ? new Date(value) : value;
  return Math.max(0, Math.floor((now.getTime() - date.getTime()) / DAY));
}

function ago(days: number, t?: Translate) {
  if (t) {
    if (days === 0) return t("board.next.agoToday");
    if (days === 1) return t("board.next.agoYesterday");
    if (days < 14) return t("board.next.agoDays", { days });
    return t("board.next.agoWeeks", { weeks: Math.round(days / 7) });
  }
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  return `${Math.round(days / 7)} weeks ago`;
}

export function nextStep(input: NextStepInput, t?: Translate): NextStep | null {
  if (t) return translated(nextStep(input), input, t);
  const now = input.now ?? new Date();
  const due =
    input.nextFollowUpAt !== null &&
    input.nextFollowUpAt !== undefined &&
    new Date(input.nextFollowUpAt).getTime() <= now.getTime();

  switch (input.stage) {
    case "WISHLIST":
      return input.hasResume
        ? { text: "Resume picked. Sent it yet?", action: "apply", cta: "Mark applied" }
        : { text: "Pick a resume for it, then apply.", action: "open", cta: "Open" };
    case "APPLIED": {
      const sent = daysSince(input.appliedAt ?? input.createdAt, now);
      if (input.quiet) {
        return {
          text: `Quiet for ${Math.round(input.quietDays / 7)} weeks. Close it as ghosted?`,
          action: "ghosted",
          cta: "Close as ghosted",
        };
      }
      if (due) {
        return {
          text: sent !== null ? `Applied ${ago(sent)}. Send a short follow-up?` : "Time for a short follow-up?",
          action: "follow_up",
          cta: "I followed up",
        };
      }
      return { text: "Waiting to hear back. Nothing to do yet.", action: null };
    }
    case "INTERVIEWING":
      if (input.quiet) {
        return {
          text: `Nothing for ${input.quietDays} days mid-process. Worth a check-in?`,
          action: "follow_up",
          cta: "I checked in",
        };
      }
      if (due) return { text: "Check in after the last conversation?", action: "follow_up", cta: "I checked in" };
      return { text: "Prep for the next round.", action: "prep", cta: "Interview page" };
    case "OFFER":
      return { text: "Decide on the offer, or ask for more.", action: "open", cta: "Open" };
    default:
      return null;
  }
}

/**
 * The same step in the reader's language. Worked out from the English one's
 * action and text rather than a second copy of the rules above, so the two can
 * never disagree about WHAT to do — only about how to say it.
 */
function translated(step: NextStep | null, input: NextStepInput, t: Translate): NextStep | null {
  if (!step) return null;
  const now = input.now ?? new Date();
  const cta = step.cta ? t(CTA_KEY[step.cta] ?? "board.next.ctaOpen") : undefined;
  const text = (() => {
    switch (step.text) {
      case "Resume picked. Sent it yet?": return t("board.next.resumePicked");
      case "Pick a resume for it, then apply.": return t("board.next.pickResume");
      case "Time for a short follow-up?": return t("board.next.followUpTime");
      case "Waiting to hear back. Nothing to do yet.": return t("board.next.waiting");
      case "Check in after the last conversation?": return t("board.next.checkIn");
      case "Prep for the next round.": return t("board.next.prep");
      case "Decide on the offer, or ask for more.": return t("board.next.offer");
    }
    if (step.action === "ghosted") return t("board.next.quietWeeks", { weeks: Math.round(input.quietDays / 7) });
    if (input.stage === "INTERVIEWING") return t("board.next.quietDays", { days: input.quietDays });
    const sent = daysSince(input.appliedAt ?? input.createdAt, now);
    return sent !== null ? t("board.next.appliedAgo", { when: ago(sent, t) }) : t("board.next.followUpTime");
  })();
  return { ...step, text, cta };
}

const CTA_KEY: Record<string, MessageKey> = {
  "Mark applied": "board.next.ctaApplied",
  Open: "board.next.ctaOpen",
  "Close as ghosted": "board.next.ctaGhosted",
  "I followed up": "board.next.ctaFollowedUp",
  "I checked in": "board.next.ctaCheckedIn",
  "Interview page": "board.next.ctaInterview",
};

/**
 * Four habits that get interviews, as four dots: a tailored resume, a letter,
 * a referral asked for, and a follow-up on the calendar. Counted only while
 * the application is still in play.
 */
export type Readiness = {
  tailored: boolean;
  letter: boolean;
  referral: boolean;
  followUp: boolean;
};

export const READINESS_LABEL: Record<keyof Readiness, string> = {
  tailored: "Tailored resume",
  letter: "Letter written",
  referral: "Referral asked",
  followUp: "Follow-up set",
};

export function readinessScore(readiness: Readiness) {
  return (Object.keys(READINESS_LABEL) as (keyof Readiness)[]).filter((key) => readiness[key]).length;
}

const READINESS_KEY = {
  tailored: "board.ready.tailored",
  letter: "board.ready.letter",
  referral: "board.ready.referral",
  followUp: "board.ready.followUp",
} as const satisfies Record<keyof Readiness, MessageKey>;

export function readinessSummary(readiness: Readiness, t?: Translate) {
  const keys = Object.keys(READINESS_LABEL) as (keyof Readiness)[];
  if (t) {
    const missing = keys.filter((key) => !readiness[key]).map((key) => t(READINESS_KEY[key]));
    if (missing.length === 0) return t("board.ready.all");
    if (missing.length === keys.length) return t("board.ready.none", { missing: missing.join(", ") });
    return t("board.ready.some", { done: keys.length - missing.length, missing: missing.join(", ") });
  }
  const done = keys.filter((key) => readiness[key]).map((key) => READINESS_LABEL[key]);
  const missing = keys.filter((key) => !readiness[key]).map((key) => READINESS_LABEL[key].toLowerCase());
  if (missing.length === 0) return "Ready: all four done";
  if (done.length === 0) return `Not started: ${missing.join(", ")}`;
  return `${done.length} of 4. Still to do: ${missing.join(", ")}`;
}
