import { endOfDay } from "@/lib/time";
import { timeZoneOf } from "@/lib/data/me";
import { contactFollowUpsDue, followUpsDue } from "@/lib/data/pipeline";
import { listProposals, PROPOSAL_LABEL } from "@/lib/data/proposals";
import { listOutbound } from "@/lib/data/outbound";
import { offersDueBy } from "@/lib/data/offers";
import { listFeed } from "@/lib/data/feed";
import { listMailToRead } from "@/lib/data/mail-sweep";

/**
 * One queue for everything that is waiting on the person.
 *
 * Before this, Today had four of them stacked down the page — the outbox, the
 * review queue, the chase list and the offer deadlines folded into it — each
 * with its own look and its own idea of what "done" means. The person's
 * question is one question, "what needs me", and the answer is one list,
 * ordered by what goes stale first: things somebody else is waiting on, then
 * what is overdue, then what is coming up.
 *
 * Each item names its own triage: `primary` and `dismiss` are verbs the screen
 * maps onto the server actions that already exist (accept a proposal, log a
 * chase, snooze it), and an assistant maps onto the tools of the same names.
 * Nothing new writes anything; this file only reads and orders.
 *
 * Sources that other work streams add plug in as another `kind` here, so the
 * screen and list_follow_ups's `inbox` pick them up without a second queue.
 * The jobs feed is one: its few strongest new matches, last in the order.
 * Mail the sweep matched and nobody has read is another. What a message means
 * is a reading, and the reading belongs to the person's own assistant, so a
 * mail row's primary verb is "ask" ("check my mail", the inbox_review
 * workflow) and never a write of its own.
 *
 * userId first, and every read it calls already filters archived rows.
 */

export type InboxKind = "proposal" | "outbound" | "offer" | "follow_up" | "contact_ping" | "mail" | "feed";

/**
 * Only the strongest few matches from the jobs feed queue here: a role that
 * fits on title, place, pay and wording is a decision to make this week, the
 * long tail is browsing and stays in the feed's own card and list_job_feed.
 */
export const INBOX_FEED_MIN_SCORE = 60;
export const INBOX_FEED_LIMIT = 3;

/**
 * Mail rows shown at once. The sweep can match dozens of threads on a first
 * run; the inbox shows the newest few and says how many more there are, since
 * one "check my mail" reads them all.
 */
export const INBOX_MAIL_LIMIT = 5;

export type InboxItem = {
  /** Unique across kinds: `${kind}:${id}`. */
  key: string;
  kind: InboxKind;
  /** The record the triage verbs act on. */
  id: string;
  title: string;
  detail: string;
  /** The line that produced it, for a proposal: the whole question is whether it is true. */
  evidence: string;
  /** What kind of thing this is, in words: "Move stage", "Follow-up", "Draft to send". */
  label: string;
  dueAt: Date | null;
  overdue: boolean;
  /** Where to look at it properly. */
  href: string;
  /**
   * The one-key / swipe-right verb, and its tool. "review" opens `href`;
   * "ask" hands `ask` to the person's assistant. Neither clears the row.
   */
  primary: { verb: "accept" | "log" | "review" | "capture" | "ask"; label: string; tool: string };
  /** What "ask" says to the assistant. Empty for every other verb. */
  ask: string;
  /** The swipe-left verb, and its tool. Null when only a person reading it can clear it. */
  dismiss: { verb: "dismiss" | "snooze"; label: string; tool: string } | null;
  /** The application or contact it is about, when there is one. */
  applicationId: string | null;
  contactId: string | null;
};

/** Lower sorts first. Somebody else is waiting on the first two. */
const RANK: Record<InboxKind, number> = {
  outbound: 0,
  proposal: 1,
  offer: 2,
  follow_up: 3,
  contact_ping: 3,
  // Unread mail may be a rejection or an invite, but nobody knows until it is
  // read; it sorts after what is dated and before postings.
  mail: 4,
  // Nobody is waiting on a posting; it sorts after everything that is.
  feed: 5,
};

export async function actionInbox(
  userId: string,
  options?: { withinDays?: number; now?: Date },
): Promise<{ items: InboxItem[]; counts: Record<InboxKind, number>; overdue: number }> {
  const within = Math.max(0, Math.min(options?.withinDays ?? 7, 60));
  const now = options?.now ?? new Date();
  const zone = await timeZoneOf(userId);
  const [proposals, drafts, offers, followUps, pings, mail, matches] = await Promise.all([
    listProposals(userId, { limit: 50 }),
    listOutbound(userId, { status: "DRAFT", limit: 20 }),
    offersDueBy(userId, endOfDay(zone, within)),
    followUpsDue(userId, within),
    contactFollowUpsDue(userId, within),
    listMailToRead(userId, INBOX_MAIL_LIMIT),
    listFeed(userId, { status: "NEW", days: 7, limit: INBOX_FEED_LIMIT, minScore: INBOX_FEED_MIN_SCORE }),
  ]);

  const items: InboxItem[] = [
    ...drafts.map(
      (row): InboxItem => ({
        key: `outbound:${row.id}`,
        kind: "outbound",
        id: row.id,
        title: row.subject || "A drafted message",
        detail: [
          `To ${row.contact?.name ?? row.toEmail}`,
          row.application ? `${row.application.roleTitle} at ${row.application.company}` : "",
        ]
          .filter(Boolean)
          .join(" · "),
        evidence: "",
        label: "Draft to send",
        dueAt: null,
        overdue: false,
        href: "/#outbox",
        // Sending is never a swipe. A message with their name on it is read first.
        primary: { verb: "review", label: "Read and send", tool: "send_outbound_email" },
        ask: "",
        dismiss: null,
        applicationId: row.application?.id ?? null,
        contactId: row.contact?.id ?? null,
      }),
    ),
    ...proposals.map(
      (proposal): InboxItem => ({
        key: `proposal:${proposal.id}`,
        kind: "proposal",
        id: proposal.id,
        title: proposal.summary,
        detail: [
          proposal.application
            ? `${proposal.application.roleTitle} at ${proposal.application.company.name}`
            : proposal.contact?.name ?? "",
          proposal.source,
        ]
          .filter(Boolean)
          .join(" · "),
        evidence: proposal.evidence,
        label: PROPOSAL_LABEL[proposal.kind],
        dueAt: proposal.createdAt,
        overdue: false,
        href: proposal.application ? `/applications/${proposal.application.id}` : "/",
        primary: { verb: "accept", label: "Accept", tool: "accept_proposal" },
        ask: "",
        dismiss: { verb: "dismiss", label: "Dismiss", tool: "dismiss_proposal" },
        applicationId: proposal.application?.id ?? null,
        contactId: proposal.contact?.id ?? null,
      }),
    ),
    ...offers.map(
      (offer): InboxItem => ({
        key: `offer:${offer.id}`,
        kind: "offer",
        id: offer.applicationId,
        title: `Answer the ${offer.application.company.name} offer`,
        detail: offer.application.roleTitle,
        evidence: "",
        label: "Offer deadline",
        dueAt: offer.respondBy,
        overdue: offer.respondBy !== null && offer.respondBy < now,
        href: `/applications/${offer.applicationId}`,
        // A deadline you cannot snooze; it clears when the stage moves.
        primary: { verb: "review", label: "Open the offer", tool: "offer_briefing" },
        ask: "",
        dismiss: null,
        applicationId: offer.applicationId,
        contactId: null,
      }),
    ),
    ...followUps.map(
      (application): InboxItem => ({
        key: `follow_up:${application.id}`,
        kind: "follow_up",
        id: application.id,
        title: `Follow up with ${application.company.name}`,
        detail: application.roleTitle,
        evidence: "",
        label: "Follow-up",
        dueAt: application.nextFollowUpAt,
        overdue: application.nextFollowUpAt !== null && application.nextFollowUpAt < now,
        href: `/applications/${application.id}`,
        primary: { verb: "log", label: "Chased", tool: "log_follow_up" },
        ask: "",
        dismiss: { verb: "snooze", label: "Snooze 3 days", tool: "snooze_follow_up" },
        applicationId: application.id,
        contactId: null,
      }),
    ),
    ...pings.map(
      (contact): InboxItem => ({
        key: `contact_ping:${contact.id}`,
        kind: "contact_ping",
        id: contact.id,
        title: `Ping ${contact.name}`,
        detail:
          [contact.title, ...contact.companies.map((company) => company.name)]
            .filter(Boolean)
            .join(" · ") || "Contact",
        evidence: "",
        label: "Ping",
        dueAt: contact.nextFollowUpAt,
        overdue: contact.nextFollowUpAt !== null && contact.nextFollowUpAt < now,
        href: `/crm/contacts/${contact.id}`,
        primary: { verb: "log", label: "Pinged", tool: "log_follow_up" },
        ask: "",
        dismiss: { verb: "snooze", label: "Snooze 3 days", tool: "snooze_follow_up" },
        applicationId: null,
        contactId: contact.id,
      }),
    ),
    ...mail.rows.map(
      (row): InboxItem => ({
        key: `mail:${row.threadId}`,
        kind: "mail",
        id: row.threadId,
        title: row.subject || "(no subject)",
        detail: [row.company, row.from].filter(Boolean).join(" · "),
        // The sweep's own note is the same sentence on nearly every row; the
        // label already says it needs reading.
        evidence: "",
        label: "Needs reading",
        dueAt: row.at,
        overdue: false,
        href: row.applicationId ? `/applications/${row.applicationId}` : "/#inbox",
        primary: { verb: "ask", label: "Check my mail", tool: "inbox_review" },
        ask: "Check my mail.",
        // For an assistant, opening a thread with get_email_thread is what takes
        // it off the list. The screen's "nothing in it" marks it read here only.
        dismiss: { verb: "dismiss", label: "Nothing in it", tool: "get_email_thread" },
        applicationId: row.applicationId,
        contactId: null,
      }),
    ),
    ...matches.items.map(
      (match): InboxItem => ({
        key: `feed:${match.id}`,
        kind: "feed",
        id: match.id,
        title: `${match.title} at ${match.company}`,
        detail: [`Fit ${match.score}`, match.location || match.workMode, match.belowFloor ? "below your floor" : ""]
          .filter(Boolean)
          .join(" · "),
        evidence: match.reasons.find((reason) => !reason.startsWith("Title")) ?? match.reasons[0] ?? "",
        label: "New match",
        dueAt: match.foundAt,
        overdue: false,
        href: match.url,
        primary: { verb: "capture", label: "Add to board", tool: "triage_job_feed" },
        ask: "",
        dismiss: { verb: "dismiss", label: "Not for me", tool: "triage_job_feed" },
        applicationId: null,
        contactId: null,
      }),
    ),
  ];

  items.sort((a, b) => {
    // Overdue first within anything dated; then by kind; then by date.
    if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
    if (RANK[a.kind] !== RANK[b.kind]) return RANK[a.kind] - RANK[b.kind];
    return (a.dueAt?.getTime() ?? 0) - (b.dueAt?.getTime() ?? 0);
  });

  // The last mail row on screen carries the count the inbox did not show.
  const lastMail = items.findLast((item) => item.kind === "mail");
  if (lastMail && mail.total > mail.rows.length) {
    lastMail.detail = [lastMail.detail, `${mail.total - mail.rows.length} more to read`].filter(Boolean).join(" · ");
  }

  const counts = { proposal: 0, outbound: 0, offer: 0, follow_up: 0, contact_ping: 0, mail: 0, feed: 0 };
  for (const item of items) counts[item.kind] += 1;
  // Mail is counted in full, not by the rows shown.
  counts.mail = mail.total;
  return { items, counts, overdue: items.filter((item) => item.overdue).length };
}
