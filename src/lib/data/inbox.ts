import { endOfDay } from "@/lib/time";
import { timeZoneOf } from "@/lib/data/me";
import { contactFollowUpsDue, followUpsDue } from "@/lib/data/pipeline";
import { listProposals, PROPOSAL_LABEL } from "@/lib/data/proposals";
import { listOutbound } from "@/lib/data/outbound";
import { offersDueBy } from "@/lib/data/offers";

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
 * Sources that other work streams add (matched jobs, mail waiting to be read)
 * plug in as another `kind` here, so the screen and list_follow_ups's `inbox`
 * pick them up without a second queue.
 *
 * userId first, and every read it calls already filters archived rows.
 */

export type InboxKind = "proposal" | "outbound" | "offer" | "follow_up" | "contact_ping";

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
  /** The one-key / swipe-right verb, and its tool. */
  primary: { verb: "accept" | "log" | "review"; label: string; tool: string };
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
};

export async function actionInbox(
  userId: string,
  options?: { withinDays?: number; now?: Date },
): Promise<{ items: InboxItem[]; counts: Record<InboxKind, number>; overdue: number }> {
  const within = Math.max(0, Math.min(options?.withinDays ?? 7, 60));
  const now = options?.now ?? new Date();
  const zone = await timeZoneOf(userId);
  const [proposals, drafts, offers, followUps, pings] = await Promise.all([
    listProposals(userId, { limit: 50 }),
    listOutbound(userId, { status: "DRAFT", limit: 20 }),
    offersDueBy(userId, endOfDay(zone, within)),
    followUpsDue(userId, within),
    contactFollowUpsDue(userId, within),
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
        dismiss: { verb: "snooze", label: "Snooze 3 days", tool: "snooze_follow_up" },
        applicationId: null,
        contactId: contact.id,
      }),
    ),
  ];

  items.sort((a, b) => {
    // Overdue first within anything dated; then by kind; then by date.
    if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
    if (RANK[a.kind] !== RANK[b.kind]) return RANK[a.kind] - RANK[b.kind];
    return (a.dueAt?.getTime() ?? 0) - (b.dueAt?.getTime() ?? 0);
  });

  const counts = { proposal: 0, outbound: 0, offer: 0, follow_up: 0, contact_ping: 0 };
  for (const item of items) counts[item.kind] += 1;
  return { items, counts, overdue: items.filter((item) => item.overdue).length };
}
