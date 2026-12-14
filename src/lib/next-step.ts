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
 */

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

function ago(days: number) {
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  return `${Math.round(days / 7)} weeks ago`;
}

export function nextStep(input: NextStepInput): NextStep | null {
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

export function readinessSummary(readiness: Readiness) {
  const keys = Object.keys(READINESS_LABEL) as (keyof Readiness)[];
  const done = keys.filter((key) => readiness[key]).map((key) => READINESS_LABEL[key]);
  const missing = keys.filter((key) => !readiness[key]).map((key) => READINESS_LABEL[key].toLowerCase());
  if (missing.length === 0) return "Ready: all four done";
  if (done.length === 0) return `Not started: ${missing.join(", ")}`;
  return `${done.length} of 4. Still to do: ${missing.join(", ")}`;
}
