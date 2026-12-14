import { db } from "@/lib/db";
import { timeZoneOf } from "@/lib/data/me";
import { createTask } from "@/lib/data/pipeline";
import { civilDay } from "@/lib/time";
import {
  NINETY_DAY_PLAN,
  PHASE_LABEL,
  addDays,
  dayNumber,
  isOneOnOne,
  phaseOf,
  startDay,
  type CareerPhase,
} from "@/lib/career";

/**
 * Career mode: what Hired is once the search is over.
 *
 * Owns no table. Everything it shows is a row that already exists — the
 * current Role and its background (where wins land), Notes tagged "1:1" on that
 * role, Tasks on that role for the 90-day plan, and SELF_REVIEW / BRAG_DOC
 * letters for the packets. That is on purpose: a parallel "journal" would be a
 * second place career history lives, and search_me would not find it.
 *
 * Archived applications are excluded by hand where the accepted one is read.
 */

export type CareerMode = {
  /** True when there is a current role, or an accepted application to make one from. */
  on: boolean;
  role: { id: string; company: string; title: string; startDate: string } | null;
  /** An accepted job with no current role in Me yet: the first thing to fix. */
  needsRole: { applicationId: string; company: string; roleTitle: string; acceptedOn: string } | null;
  /** Day 1 is the first day. Null when no start date is known. */
  day: number | null;
  phase: CareerPhase;
  phaseLabel: string;
  wins: { lastLoggedDaysAgo: number | null; thisWeek: boolean };
  oneOnOnes: { count: number; last: { id: string; title: string; on: string } | null };
  plan: {
    started: boolean;
    done: number;
    total: number;
    next: { id: string; title: string; dueOn: string | null } | null;
  };
  packets: { id: string; kind: "SELF_REVIEW" | "BRAG_DOC"; title: string; updatedOn: string }[];
  /** The one thing to do next, in a sentence. */
  nextStep: string;
};

export async function careerMode(userId: string, now = new Date()): Promise<CareerMode> {
  const zone = await timeZoneOf(userId);
  const today = civilDay(now, zone);

  const [role, accepted] = await Promise.all([
    db.role.findFirst({
      where: { userId, isCurrent: true },
      orderBy: { sortOrder: "asc" },
      select: { id: true, company: true, title: true, startDate: true, backgroundUpdatedAt: true },
    }),
    db.application.findFirst({
      where: { userId, stage: "ACCEPTED", archivedAt: null },
      orderBy: [{ closedAt: "desc" }, { updatedAt: "desc" }],
      select: { id: true, roleTitle: true, closedAt: true, updatedAt: true, company: { select: { name: true } } },
    }),
  ]);

  const acceptedOn = accepted ? civilDay(accepted.closedAt ?? accepted.updatedAt, zone) : null;

  // The start: the role's own date when it parses, else the day they accepted.
  // An accepted job from years ago is not a start date for today's role.
  const fromRole = role ? startDay(role.startDate) : null;
  const start = fromRole ?? (acceptedOn && dayNumber(acceptedOn, today) <= 365 ? acceptedOn : null);
  const day = start ? dayNumber(start, today) : null;
  const usableDay = day != null && day >= 1 ? day : null;
  const phase = phaseOf(usableDay);

  const needsRole =
    !role && accepted && acceptedOn && dayNumber(acceptedOn, today) <= 365
      ? {
          applicationId: accepted.id,
          company: accepted.company.name,
          roleTitle: accepted.roleTitle,
          acceptedOn,
        }
      : null;

  if (!role) {
    return {
      on: needsRole !== null,
      role: null,
      needsRole,
      day: usableDay,
      phase,
      phaseLabel: PHASE_LABEL[phase],
      wins: { lastLoggedDaysAgo: null, thisWeek: false },
      oneOnOnes: { count: 0, last: null },
      plan: { started: false, done: 0, total: NINETY_DAY_PLAN.length, next: null },
      packets: [],
      nextStep: needsRole
        ? `Add ${needsRole.roleTitle} at ${needsRole.company} to Me as your current role, so wins have somewhere to land.`
        : "Nothing is marked as your current role.",
    };
  }

  const planTitles = NINETY_DAY_PLAN.map((item) => item.title);
  const [notes, planTasks, letters] = await Promise.all([
    db.note.findMany({
      where: { userId, roleId: role.id },
      orderBy: { createdAt: "desc" },
      select: { id: true, title: true, tags: true, createdAt: true },
    }),
    db.task.findMany({
      where: { userId, roleId: role.id, title: { in: planTitles } },
      orderBy: { dueAt: "asc" },
      select: { id: true, title: true, done: true, dueAt: true },
    }),
    db.letter.findMany({
      // Same filter letters.ts spells: one on an archived application is gone.
      where: {
        userId,
        kind: { in: ["SELF_REVIEW", "BRAG_DOC"] },
        OR: [{ applicationId: null }, { application: { archivedAt: null } }],
      },
      orderBy: { updatedAt: "desc" },
      take: 5,
      select: { id: true, kind: true, title: true, updatedAt: true },
    }),
  ]);

  const oneOnOnes = notes.filter((note) => isOneOnOne(note.tags));
  const lastWinDays = Math.max(0, dayNumber(civilDay(role.backgroundUpdatedAt, zone), today) - 1);
  const open = planTasks.filter((task) => !task.done);
  const next = open[0] ?? null;

  const plan = {
    started: planTasks.length > 0,
    done: planTasks.length - open.length,
    total: NINETY_DAY_PLAN.length,
    next: next ? { id: next.id, title: next.title, dueOn: next.dueAt ? civilDay(next.dueAt, zone) : null } : null,
  };

  let nextStep: string;
  if (!plan.started && (usableDay == null || usableDay <= 90)) {
    nextStep = "Start the 90-day plan: nine dated steps on this role, from what you were hired to do to the review.";
  } else if (lastWinDays >= 7) {
    nextStep = `Nothing logged on ${role.company} for ${lastWinDays} days. Name one thing that went well this week.`;
  } else if (plan.next) {
    nextStep = `Next on the plan: ${plan.next.title}.`;
  } else if (oneOnOnes.length === 0) {
    nextStep = "Keep notes from your next 1:1 here, tagged 1:1, so the review writes itself.";
  } else {
    nextStep = "Keep logging. A review or promotion packet is one ask away when you need it.";
  }

  return {
    on: true,
    role: { id: role.id, company: role.company, title: role.title, startDate: role.startDate },
    needsRole: null,
    day: usableDay,
    phase,
    phaseLabel: PHASE_LABEL[phase],
    wins: { lastLoggedDaysAgo: lastWinDays, thisWeek: lastWinDays < 7 },
    oneOnOnes: {
      count: oneOnOnes.length,
      last: oneOnOnes[0]
        ? { id: oneOnOnes[0].id, title: oneOnOnes[0].title, on: civilDay(oneOnOnes[0].createdAt, zone) }
        : null,
    },
    plan,
    packets: letters.map((letter) => ({
      id: letter.id,
      kind: letter.kind as "SELF_REVIEW" | "BRAG_DOC",
      title: letter.title,
      updatedOn: civilDay(letter.updatedAt, zone),
    })),
    nextStep,
  };
}

/**
 * Put the 90-day plan on the current role (or the named one) as dated tasks.
 * Idempotent: a step already on that role, by title, is skipped, so running it
 * twice is safe and running it after deleting one step puts that step back.
 * Days count from the role's start date, or from today when it has none.
 */
export async function startNinetyDayPlan(
  userId: string,
  roleId?: string,
  now = new Date(),
): Promise<{ roleId: string; created: { title: string; dueOn: string }[]; skipped: number }> {
  const role = roleId
    ? await db.role.findFirst({ where: { id: roleId, userId }, select: { id: true, startDate: true } })
    : await db.role.findFirst({
        where: { userId, isCurrent: true },
        orderBy: { sortOrder: "asc" },
        select: { id: true, startDate: true },
      });
  if (!role) {
    throw new Error(
      roleId
        ? `No role with id ${roleId}.`
        : "Nothing in Me is marked as the current role. Add the new job as a role first (create_role with is_current true).",
    );
  }
  const zone = await timeZoneOf(userId);
  const today = civilDay(now, zone);
  const start = startDay(role.startDate) ?? today;

  const existing = await db.task.findMany({
    where: { userId, roleId: role.id, title: { in: NINETY_DAY_PLAN.map((item) => item.title) } },
    select: { title: true },
  });
  const have = new Set(existing.map((task) => task.title));

  const created: { title: string; dueOn: string }[] = [];
  for (const item of NINETY_DAY_PLAN) {
    if (have.has(item.title)) continue;
    // A step whose day has already passed lands today rather than in the past,
    // where it would only show as overdue.
    const due = addDays(start, item.onDay - 1);
    const dueOn = due < today ? today : due;
    await createTask(userId, { title: item.title, detail: item.detail, dueAt: dueOn, roleId: role.id });
    created.push({ title: item.title, dueOn });
  }
  return { roleId: role.id, created, skipped: NINETY_DAY_PLAN.length - created.length };
}
