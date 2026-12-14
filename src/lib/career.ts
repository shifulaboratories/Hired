/**
 * The pure rules of career mode: what phase somebody is in, and the 90-day
 * plan. No database and no imports, so tools/rules.test.mjs pins them.
 *
 * Career mode is what Hired is after the search ends. The tracker every other
 * product is goes quiet the day an offer is signed, and two years later the
 * next search starts from a role with an empty background. This keeps Me
 * growing: wins as they happen, 1:1 notes, and the review and promotion
 * packets that are built from both.
 */

export type CareerPhase = "first-30" | "first-60" | "first-90" | "settled";

export const PHASE_LABEL: Record<CareerPhase, string> = {
  "first-30": "Learning the job",
  "first-60": "Taking things on",
  "first-90": "Owning something",
  settled: "In the job",
};

/** Day 1 is the first day. Null (no start known) reads as settled. */
export function phaseOf(day: number | null): CareerPhase {
  if (day == null || day > 90) return "settled";
  if (day <= 30) return "first-30";
  if (day <= 60) return "first-60";
  return "first-90";
}

/**
 * A role's free-text start date as a civil day, or null.
 *
 * Roles carry "2026-11", "2026-11-03", "Nov 2026" or nothing, because people
 * type them. A month with no day is read as its first.
 */
export function startDay(value: string): string | null {
  const text = value.trim();
  const full = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (full) return text;
  const month = /^(\d{4})-(\d{2})$/.exec(text);
  if (month) return `${month[1]}-${month[2]}-01`;
  const named = /^([A-Za-z]{3,9})\.?\s+(\d{4})$/.exec(text);
  if (named) {
    const index = [
      "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec",
    ].indexOf(named[1]!.slice(0, 3).toLowerCase());
    if (index >= 0) return `${named[2]}-${String(index + 1).padStart(2, "0")}-01`;
  }
  return null;
}

/** Whole days from one civil day to another, plus one: the start day is day 1. */
export function dayNumber(fromDay: string, today: string): number {
  const a = Date.parse(`${fromDay}T00:00:00Z`);
  const b = Date.parse(`${today}T00:00:00Z`);
  return Math.floor((b - a) / 86_400_000) + 1;
}

/** The civil day `days` after `day`. */
export function addDays(day: string, days: number): string {
  const at = new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000);
  return at.toISOString().slice(0, 10);
}

export type PlanItem = { title: string; detail: string; onDay: number };

/**
 * The plan, deliberately short. Nine things people forget, in the order they
 * matter, each due on a day counted from the first one. Titles are the
 * identity — re-running skips any already on this role — so change one only
 * knowing that an older plan will then get a second copy of it.
 */
export const NINETY_DAY_PLAN: PlanItem[] = [
  {
    title: "Write down what you were hired to do",
    detail: "The problem they described in the interviews, in their words. The 90-day review is measured against it.",
    onDay: 1,
  },
  {
    title: "Agree a 1:1 rhythm with your manager",
    detail: "Weekly or every other week. Ask how they will judge your first 90 days, and write the answer down.",
    onDay: 5,
  },
  {
    title: "Meet the people your work depends on",
    detail: "Five to eight short conversations. Add each person under People so they are there next time.",
    onDay: 10,
  },
  {
    title: "Pick one early win",
    detail: "Small, visible and finished inside the month. Say it out loud to your manager.",
    onDay: 20,
  },
  {
    title: "30-day check-in",
    detail: "What you have learned and what surprised you. Log it on this role, then ask your manager what to change.",
    onDay: 30,
  },
  {
    title: "Ship the early win",
    detail: "Then log it as a win while you still remember the numbers.",
    onDay: 45,
  },
  {
    title: "60-day check-in",
    detail: "What you own now that you did not on day one. Log it on this role.",
    onDay: 60,
  },
  {
    title: "Draft your 90-day review",
    detail: "Ask your assistant for a self-review from this role's background. Every line should trace to something you logged.",
    onDay: 80,
  },
  {
    title: "90-day review with your manager",
    detail: "Bring the draft. Agree the next quarter's goals and write them on this role.",
    onDay: 90,
  },
];

/** The tag 1:1 notes carry. Matched without case. */
export const ONE_ON_ONE_TAG = "1:1";

export function isOneOnOne(tags: string[]): boolean {
  return tags.some((tag) => tag.trim().toLowerCase() === ONE_ON_ONE_TAG);
}
