import { canGoQuiet } from "@/lib/quiet";
import { db } from "@/lib/db";
import { dueNow, listSchedule } from "@/lib/data/schedule";
import { diagnoseSearch, listApplications, pipelineStats, STAGE_LABEL } from "@/lib/data/pipeline";
import { timeZoneOf } from "@/lib/data/me";
import { civilDay, clockIn, weekdayIn } from "@/lib/time";
import { digestEmail, digestLinks, nudgeEmail, sendEmail, winsEmail } from "@/lib/email";
import { getSettings, emailIsConfigured } from "@/lib/settings";
import { scheduleStates } from "@/lib/data/scheduled";
import { newSince } from "@/lib/data/feed";
import { planWeek } from "@/lib/data/search-plan";
import { shortMoney } from "@/lib/salary";

/**
 * The two messages this app is willing to send you.
 *
 * Everything else here reaches you because you opened it. These are the only
 * things that go the other way, and the rules around them are deliberately
 * tight:
 *
 * - **Off until you turn them on.** Both default to false, and no admin can
 *   turn them on for somebody else. The first upgrade after this shipped must
 *   not be the day the app started emailing people.
 * - **The nudge only arrives on a day something is due.** A daily mail that
 *   says "nothing today" every day is a daily mail people filter, and then the
 *   one that mattered goes in the same folder.
 * - **Sent once per day, per person, in THEIR zone.** `lastDigestOn` and
 *   `lastNudgeOn` hold a civil day string rather than a timestamp, which is
 *   what makes the sweep safe to run hourly — or twice, by a cron that
 *   overlapped.
 * - **Run by the in-app scheduler, under a lease.** src/lib/jobs.ts calls the
 *   sweep below every half hour, holding a Postgres lease so only one replica
 *   runs it; /api/digest/<token> still works for an outside scheduler and takes
 *   the same lease. (Until December 2026 the outside scheduler was the only
 *   way, and almost nobody set one up.)
 */

/**
 * The three messages this app can send a member.
 *
 * "wins" is the third and the only one addressed to somebody who is NOT
 * searching: once a month, name one thing that went well so it lands in Me
 * while you still remember it. It is normally turned on at the moment the
 * other two are turned off, which is the day an offer is accepted.
 */
export type DigestKind = "weekly" | "nudge" | "wins";

/** Unanswered monthly mails after which it stops sending. Three is a decline. */
const WINS_GIVE_UP_AFTER = 3;

/** The last day of a civil month, so the wins mail lands at the end of one. */
function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export type DigestContent = {
  kind: DigestKind;
  /** The email subject. Says the number, because that is what gets it opened. */
  subject: string;
  /** The opening line, in the app's voice. */
  intro: string;
  sections: { heading: string; lines: string[] }[];
  /** True when there is genuinely nothing to say. The nudge does not send. */
  empty: boolean;
};

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

/** One feed row as one line of mail: the role, the place, the pay, the score. */
function feedLine(item: {
  title: string;
  company: string;
  location: string;
  salaryMax: number | null;
  salaryCurrency: string;
  score: number;
  url: string;
}): string {
  const pay = item.salaryMax ? `, up to ${shortMoney(item.salaryMax, item.salaryCurrency)}` : "";
  const place = item.location ? ` (${item.location})` : "";
  return `${item.title} at ${item.company}${place}${pay}. Fit ${item.score}/100. ${item.url}`.trim();
}

/**
 * What is owed today.
 *
 * Deliberately short. It is read on a phone before work, and its whole job is
 * to get somebody to open the app — so it names the things and stops.
 */
export async function nudgeContent(userId: string): Promise<DigestContent> {
  const [due, matches] = await Promise.all([
    dueNow(userId),
    newSince(userId, new Date(Date.now() - 86_400_000), 5),
  ]);
  const sections: { heading: string; lines: string[] }[] = [];

  if (due.offers.length > 0) {
    sections.push({
      heading: "Answer by today",
      lines: due.offers.map((item) => `${item.title} — ${item.detail}`),
    });
  }
  if (due.followUps.length > 0) {
    sections.push({
      heading: "Chase",
      lines: due.followUps.map(
        (item) => `${item.title} — ${item.detail}${item.overdue ? " (overdue)" : ""}`,
      ),
    });
  }
  if (due.pings.length > 0) {
    sections.push({
      heading: "Ping",
      lines: due.pings.map((item) => `${item.title} — ${item.detail}`),
    });
  }
  if (due.tasks.length > 0) {
    sections.push({
      heading: "Tasks",
      lines: due.tasks.map((item) => `${item.title}${item.detail ? ` — ${item.detail}` : ""}`),
    });
  }

  // The daily list. A new match is something worth opening the app for, so
  // it counts toward whether the nudge sends at all.
  if (matches.length > 0) {
    sections.push({ heading: "New matches", lines: matches.map(feedLine) });
  }

  const overdue =
    due.offers.filter((item) => item.overdue).length +
    due.followUps.filter((item) => item.overdue).length +
    due.tasks.filter((item) => item.overdue).length;

  return {
    kind: "nudge",
    subject:
      due.total === 0
        ? matches.length > 0
          ? `${plural(matches.length, "new match", "new matches")} from the boards you watch`
          : "Nothing due today"
        : `${plural(due.total, "thing")} today${overdue > 0 ? `, ${overdue} already late` : ""}`,
    intro:
      due.offers.length > 0
        ? "An offer needs an answer. That one first."
        : overdue > 0
          ? "Some of this was due before today."
          : due.total === 0
            ? "Nothing is due. These are new on the boards you watch and fit your plan."
            : "Here is what today owes.",
    sections,
    empty: due.total === 0 && matches.length === 0,
  };
}

/**
 * The week: what happened, what is coming, and the one thing worth fixing.
 *
 * Built from the same reads `pipeline_review` and `log_my_week` walk an
 * assistant through, which is on purpose — the mail and the conversation
 * should not disagree about how the search is going.
 */
export async function weeklyContent(userId: string): Promise<DigestContent> {
  const zone = await timeZoneOf(userId);
  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  const weekAhead = new Date(now.getTime() + 7 * 86_400_000);

  const [stats, quietRows, past, ahead, diagnosis, lastWeek, matches] = await Promise.all([
    pipelineStats(userId),
    listApplications(userId, { quietForDays: 14, posting: false }),
    listSchedule(userId, weekAgo, now),
    listSchedule(userId, now, weekAhead),
    diagnoseSearch(userId),
    // The week just finished: this mail goes out on a Monday.
    planWeek(userId, { weekOf: new Date(now.getTime() - 3 * 86_400_000) }),
    newSince(userId, weekAgo, 5),
  ]);
  // The same rule as morning_brief: a wishlist row was never sent, so it has
  // nobody to chase. See canGoQuiet.
  const quiet = quietRows.filter((row) => canGoQuiet(row.stage));

  const moves = past.filter((entry) => entry.kind === "ACTIVITY");
  const coming = ahead.filter((entry) => entry.kind !== "ACTIVITY");

  const sections: { heading: string; lines: string[] }[] = [];

  sections.push({
    heading: "Where it stands",
    lines: [
      `${plural(stats.active, "application")} still live`,
      `${plural(stats.interviews, "interview")} in play`,
      stats.offers > 0 ? `${plural(stats.offers, "offer")} on the table` : "",
      `${plural(stats.thisWeek, "application")} sent this week`,
    ].filter(Boolean),
  });

  if (moves.length > 0) {
    sections.push({
      heading: "What moved",
      // The company is already folded into the title by listSchedule.
      lines: moves.slice(0, 8).map((entry) => entry.title),
    });
  }

  if (coming.length > 0) {
    sections.push({
      heading: "This week",
      lines: coming
        .slice(0, 10)
        .map((entry) => `${civilDay(entry.date, zone)} — ${entry.title}`),
    });
  }

  if (quiet.length > 0) {
    sections.push({
      heading: "Gone quiet",
      lines: quiet
        .slice(0, 8)
        .map(
          (row) =>
            `${row.company.name} — ${row.roleTitle}, ${plural(row.quietDays, "day")} since anything happened (${STAGE_LABEL[row.stage]})`,
        ),
    });
  }

  // The Friday retro, for whoever did not open the app on Friday. Only with a
  // plan: without one there is nothing to read the week against.
  if (lastWeek.plan.exists) {
    sections.push({ heading: "Last week against your plan", lines: lastWeek.lines });
  }

  if (matches.length > 0) {
    sections.push({ heading: "Best new matches", lines: matches.map(feedLine) });
  }

  // The headline only, not the whole report. A weekly mail carrying six
  // findings is a weekly mail nobody acts on — and the diagnosis withholds its
  // own headline until there is enough data to mean it.
  if (diagnosis.confident) {
    sections.push({ heading: "Worth fixing", lines: [diagnosis.headline, diagnosis.detail] });
  }

  const nothing = stats.total === 0;
  return {
    kind: "weekly",
    subject: nothing
      ? "Your week — nothing on the board yet"
      : `Your week — ${plural(stats.active, "live application")}, ${plural(coming.length, "thing")} coming up`,
    intro: nothing
      ? "Nothing on the board yet. The fastest way to start is to paste a job link into the chat and let it capture the posting."
      : moves.length === 0
        ? "Quiet week — nothing was logged against anything."
        : `${plural(moves.length, "thing")} happened.`,
    sections,
    empty: false,
  };
}

export async function digestContent(userId: string, kind: DigestKind) {
  if (kind === "nudge") return nudgeContent(userId);
  // Imported lazily so the cycle stays type-only: wins.ts takes DigestContent
  // from here, and a value import in both directions is a real one.
  if (kind === "wins") return (await import("@/lib/data/wins")).winsContent(userId);
  return weeklyContent(userId);
}

export type DigestPreferences = {
  weeklyDigest: boolean;
  dailyNudge: boolean;
  winsNudge: boolean;
  digestHour: number;
  lastDigestOn: string;
  lastNudgeOn: string;
  lastWinsOn: string;
  /** How many wins mails have gone unanswered. At three it stops sending. */
  winsQuiet: number;
  /** Whether the instance can send at all. A switch that cannot work is a lie. */
  emailConfigured: boolean;
  /**
   * Whether anything calls the digest address on a schedule. Empty when it
   * does; otherwise the sentence to say before promising a Monday summary.
   */
  scheduleNote: string;
};

export async function getDigestPreferences(userId: string): Promise<DigestPreferences> {
  const [profile, settings] = await Promise.all([
    db.profile.findUnique({
      where: { userId },
      select: {
        weeklyDigest: true,
        dailyNudge: true,
        winsNudge: true,
        digestHour: true,
        lastDigestOn: true,
        lastNudgeOn: true,
        lastWinsOn: true,
        winsQuiet: true,
      },
    }),
    getSettings(),
  ]);
  const schedule = (await scheduleStates(settings)).digest;
  return {
    weeklyDigest: profile?.weeklyDigest ?? false,
    dailyNudge: profile?.dailyNudge ?? false,
    winsNudge: profile?.winsNudge ?? false,
    digestHour: profile?.digestHour ?? 8,
    lastDigestOn: profile?.lastDigestOn ?? "",
    lastNudgeOn: profile?.lastNudgeOn ?? "",
    lastWinsOn: profile?.lastWinsOn ?? "",
    winsQuiet: profile?.winsQuiet ?? 0,
    emailConfigured: emailIsConfigured(settings),
    scheduleNote: schedule.note,
  };
}

export async function setDigestPreferences(
  userId: string,
  patch: {
    weeklyDigest?: boolean;
    dailyNudge?: boolean;
    winsNudge?: boolean;
    digestHour?: number;
  },
) {
  const data: {
    weeklyDigest?: boolean;
    dailyNudge?: boolean;
    winsNudge?: boolean;
    digestHour?: number;
    winsQuiet?: number;
  } = {};
  if (patch.weeklyDigest !== undefined) data.weeklyDigest = patch.weeklyDigest;
  if (patch.dailyNudge !== undefined) data.dailyNudge = patch.dailyNudge;
  if (patch.winsNudge !== undefined) {
    data.winsNudge = patch.winsNudge;
    // Switching it on — or off and on — is a fresh answer to the question the
    // give-up counter was asking, so the count starts again.
    data.winsQuiet = 0;
  }
  if (patch.digestHour !== undefined) {
    const hour = Math.trunc(patch.digestHour);
    if (!Number.isFinite(hour) || hour < 0 || hour > 23) {
      throw new Error("The hour is a number from 0 to 23, in your own time zone.");
    }
    data.digestHour = hour;
  }
  await db.profile.upsert({ where: { userId }, update: data, create: { userId, ...data } });
  return getDigestPreferences(userId);
}

export type SendOutcome =
  | { sent: true; kind: DigestKind; to: string; subject: string }
  | { sent: false; kind: DigestKind; reason: string };

/**
 * Send one person one message, now.
 *
 * `force` is what the "send me one now" button passes: it skips the
 * once-a-day guard and the empty check, because somebody who just clicked a
 * button is entitled to see what the mail looks like even on a quiet day. It
 * does NOT skip the opt-in — there is no path in this file that mails somebody
 * who has not asked to be mailed, and `force` must never become one.
 */
export async function sendDigest(
  userId: string,
  kind: DigestKind,
  options?: { force?: boolean; now?: Date },
): Promise<SendOutcome> {
  const now = options?.now ?? new Date();
  const [user, settings] = await Promise.all([
    db.user.findUnique({
      where: { id: userId },
      select: {
        email: true,
        name: true,
        isActive: true,
        profile: {
          select: {
            timeZone: true,
            weeklyDigest: true,
            dailyNudge: true,
            winsNudge: true,
            lastDigestOn: true,
            lastNudgeOn: true,
            lastWinsOn: true,
          },
        },
      },
    }),
    getSettings(),
  ]);
  if (!user) return { sent: false, kind, reason: "No such account" };
  if (!user.isActive) return { sent: false, kind, reason: "That account is suspended" };
  if (!emailIsConfigured(settings)) {
    return { sent: false, kind, reason: "Email is not configured on this instance" };
  }

  const wanted =
    kind === "weekly"
      ? user.profile?.weeklyDigest
      : kind === "wins"
        ? user.profile?.winsNudge
        : user.profile?.dailyNudge;
  if (!wanted) return { sent: false, kind, reason: "They have not asked for this one" };

  // As in the sweep: the stored zone verbatim, so "" means the host's clock
  // rather than UTC and the stamp lands on the same civil day the content was
  // built for.
  const zone = user.profile?.timeZone ?? "";
  const today = civilDay(now, zone);
  const already =
    kind === "weekly"
      ? user.profile?.lastDigestOn
      : kind === "wins"
        ? user.profile?.lastWinsOn
        : user.profile?.lastNudgeOn;
  if (!options?.force && already === today) {
    return { sent: false, kind, reason: "Already sent today" };
  }

  const content = await digestContent(userId, kind);
  // A nudge with nothing in it is not sent. A daily mail that says "nothing
  // today" every day is a daily mail people filter, and then the one that
  // mattered lands in the same folder.
  if (content.empty && !options?.force) {
    // NOT stamped. Stamping shut the whole day off: an 8am sweep finding
    // nothing due meant a task created at nine and due today produced no nudge
    // at all. Rebuilding an empty answer costs a few indexed reads an hour;
    // missing the one thing somebody asked to be reminded of costs the feature.
    return { sent: false, kind, reason: "Nothing was due" };
  }

  const base = (settings.publicUrl || "").replace(/\/$/, "");
  const shell =
    kind === "nudge" ? nudgeEmail : kind === "wins" ? winsEmail : digestEmail;
  const message = shell({
    instanceName: settings.instanceName,
    name: user.name,
    content,
    appUrl: base,
    links: await digestLinks(userId, kind, settings),
  });

  const result = await sendEmail({
    to: user.email,
    subject: message.subject,
    html: message.html,
    text: message.text,
    headers: message.headers,
    settings,
  });
  if (!result.ok) return { sent: false, kind, reason: result.error };

  await stamp(userId, kind, today);
  return { sent: true, kind, to: user.email, subject: message.subject };
}

async function stamp(userId: string, kind: DigestKind, day: string) {
  await db.profile.updateMany({
    where: { userId },
    data:
      kind === "weekly"
        ? { lastDigestOn: day }
        : kind === "wins"
          ? // The quiet counter goes up on the way out, not on the way in: a
            // mail somebody has ignored three times is a mail they have
            // declined, and an append to the current role resets it the moment they answer one.
            { lastWinsOn: day, winsQuiet: { increment: 1 } }
          : { lastNudgeOn: day },
  });
}

/**
 * All four numbers count MESSAGES, not people.
 *
 * `considered` was a count of profiles while `skipped` counted profile-by-kind,
 * so ten people subscribed to both, on a quiet morning, reported 10 considered
 * and 20 skipped — a report handed straight back to whatever scheduler called
 * the endpoint. One unit throughout: considered = sent + skipped + failed.
 */
export type SweepReport = {
  considered: number;
  sent: number;
  skipped: number;
  failed: number;
  problems: string[];
};

/**
 * The sweep. Run it hourly; it decides who is due.
 *
 * Everything about who gets what lives here rather than in the scheduler, so
 * the address a self-hoster points cron at never needs to change and running
 * it more often than necessary costs a few queries rather than a duplicate
 * mail. An hour that is nobody's hour sends nothing.
 *
 * The weekly one goes out on Monday, in the reader's own week — a Sunday
 * evening summary is a summary read on Monday morning anyway, and Monday is
 * when somebody can act on it.
 */
export async function runDigestSweep(now = new Date()): Promise<SweepReport> {
  const settings = await getSettings();
  if (!emailIsConfigured(settings)) {
    return {
      considered: 0,
      sent: 0,
      skipped: 0,
      failed: 0,
      problems: ["Email is not configured"],
    };
  }

  const profiles = await db.profile.findMany({
    where: { OR: [{ weeklyDigest: true }, { dailyNudge: true }, { winsNudge: true }] },
    select: {
      userId: true,
      timeZone: true,
      digestHour: true,
      weeklyDigest: true,
      dailyNudge: true,
      winsNudge: true,
      lastDigestOn: true,
      lastNudgeOn: true,
      lastWinsOn: true,
      winsQuiet: true,
      user: { select: { isActive: true } },
    },
  });

  const report: SweepReport = { considered: 0, sent: 0, skipped: 0, failed: 0, problems: [] };

  for (const profile of profiles) {
    const wants =
      (profile.weeklyDigest ? 1 : 0) + (profile.dailyNudge ? 1 : 0) + (profile.winsNudge ? 1 : 0);
    report.considered += wants;
    if (!profile.user.isActive) {
      report.skipped += wants;
      continue;
    }
    // The profile's zone verbatim, empty string included. "" is SERVER_ZONE —
    // the host's clock — and it is what every account has until somebody sets
    // one, and what timeZoneOf hands to everything that builds the content.
    // Defaulting to "UTC" here instead meant the sweep decided "their 8am" in
    // UTC while the mail described a day computed in the host's zone: on a box
    // in Los Angeles the nudge went out at midnight, and for eight hours of
    // every day the stamp's civil day and the content's were different days.
    const zone = profile.timeZone;
    const here = clockIn(now, zone);
    const today = civilDay(now, zone);

    // Their hour, or any hour after it on the same day — a scheduler that
    // missed 08:00 should still deliver at 09:00 rather than skip the day.
    const reached = here.hour >= profile.digestHour;

    for (const kind of ["nudge", "weekly", "wins"] as const) {
      const wanted =
        kind === "weekly"
          ? profile.weeklyDigest
          : kind === "wins"
            ? profile.winsNudge
            : profile.dailyNudge;
      // A message they never asked for is not a message this sweep considered,
      // so it is not one it skipped either. Counted out before anything else,
      // which is what keeps considered = sent + skipped + failed true.
      if (!wanted) continue;
      const already =
        kind === "weekly"
          ? profile.lastDigestOn
          : kind === "wins"
            ? profile.lastWinsOn
            : profile.lastNudgeOn;
      // Monday, in their week. A Sunday-evening summary is read on Monday
      // morning anyway, and Monday is when somebody can act on it. The wins
      // mail asks a question about a month, so it goes on the last day of one —
      // "tell me about September" lands badly on the 3rd of September.
      const rightDay =
        kind === "weekly"
          ? weekdayIn(now, zone) === 1
          : kind === "wins"
            ? here.day === lastDayOfMonth(here.year, here.month)
            : true;
      // Three unanswered is a decline. Logging a win, or switching the setting
      // off and on, resets the count.
      const declined = kind === "wins" && profile.winsQuiet >= WINS_GIVE_UP_AFTER;
      if (!reached || !rightDay || declined || already === today) {
        report.skipped += 1;
        continue;
      }
      try {
        const outcome = await sendDigest(profile.userId, kind, { now });
        if (outcome.sent) report.sent += 1;
        else report.skipped += 1;
      } catch (error) {
        report.failed += 1;
        report.problems.push(
          `${kind} for one account: ${error instanceof Error ? error.message : "failed"}`,
        );
      }
    }
  }

  return report;
}

// ---------------------------------------------------------------------------
// Stopping one from the mail itself
// ---------------------------------------------------------------------------

const PROFILE_FLAG = { weekly: "weeklyDigest", nudge: "dailyNudge", wins: "winsNudge" } as const;

/**
 * Whether this person still gets this mail, for the page an unsubscribe link
 * opens. The address is masked: the page is reachable by anyone holding the
 * link, and "is this mine?" needs the shape of it, not all of it.
 */
export async function digestSubscription(
  userId: string,
  kind: DigestKind,
): Promise<{ on: boolean; maskedEmail: string } | null> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { email: true, profile: { select: { [PROFILE_FLAG[kind]]: true } } },
  });
  if (!user) return null;
  const profile = user.profile as Record<string, boolean> | null;
  return { on: Boolean(profile?.[PROFILE_FLAG[kind]]), maskedEmail: maskEmail(user.email) };
}

/**
 * Switch one mail off. Only ever off: this is what the signed link in a
 * digest's footer and its List-Unsubscribe header call, and a link that could
 * also switch things on would be a link that could start mail.
 *
 * Turning the wins mail off this way does not reset its quiet counter — that
 * is what switching it back on in Settings does.
 */
export async function unsubscribeDigest(userId: string, kind: DigestKind): Promise<void> {
  await db.profile.updateMany({ where: { userId }, data: { [PROFILE_FLAG[kind]]: false } });
}

function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!domain) return "your address";
  const shown = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${shown}${"•".repeat(Math.max(1, Math.min(local.length - shown.length, 6)))}@${domain}`;
}
