import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { createInvite, type InviteResult } from "@/lib/data/users";

/**
 * Invite a friend: a member brings someone in directly, past the waitlist.
 *
 * It is the admin's invitation, `createInvite`, with three differences that are
 * the whole of this file. A member may only invite a MEMBER. They get a fixed
 * number, the Friend invitations setting, which is 0 — off — until the owner
 * picks one. And a member's invitation never replaces one already waiting for
 * that address, because createInvite's "re-inviting replaces" rule is an
 * admin's convenience: in a member's hands it would let them swap out an
 * invitation the owner sent with a password, or one a Stripe checkout made.
 *
 * userId first, as in every content file: the count and the list are one
 * person's own invitations, and nobody else's are readable from here.
 */

export type FriendInvite = {
  email: string;
  status: "joined" | "waiting" | "expired";
  sentAt: Date;
};

export type FriendInviteStatus = {
  /** The instance's number. 0 means the feature is off here. */
  allowed: number;
  /** Joined plus still waiting. An expired invitation gives its place back. */
  used: number;
  left: number;
  sent: FriendInvite[];
};

export async function friendInviteStatus(userId: string): Promise<FriendInviteStatus> {
  const settings = await getSettings();
  const rows = await db.invite.findMany({
    where: { invitedById: userId },
    orderBy: { createdAt: "desc" },
    select: { email: true, acceptedAt: true, expiresAt: true, createdAt: true },
    take: 200,
  });
  const now = new Date();
  const sent: FriendInvite[] = rows.map((row) => ({
    email: row.email,
    status: row.acceptedAt ? "joined" : row.expiresAt > now ? "waiting" : "expired",
    sentAt: row.createdAt,
  }));
  const used = sent.filter((row) => row.status !== "expired").length;
  return {
    allowed: settings.friendInvites,
    used,
    left: Math.max(0, settings.friendInvites - used),
    sent,
  };
}

export async function inviteFriend(
  userId: string,
  input: { email: string; baseUrl: string },
): Promise<InviteResult & { left: number }> {
  const status = await friendInviteStatus(userId);
  if (status.allowed === 0) {
    throw new Error("Inviting friends isn't turned on for this instance. The owner can turn it on in Admin → Variables.");
  }
  if (status.left === 0) {
    throw new Error(
      `You've used all ${status.allowed} of your invitations. One that expires unused comes back to you.`,
    );
  }

  const actor = await db.user.findUnique({ where: { id: userId } });
  if (!actor || !actor.isActive) throw new Error("No such account.");

  const email = input.email.trim().toLowerCase();
  const waiting = await db.invite.findFirst({
    where: { email, acceptedAt: null, expiresAt: { gt: new Date() } },
    select: { id: true },
  });
  if (waiting) throw new Error("That person already has an invitation waiting.");

  const result = await createInvite({ actor, email, role: "MEMBER", baseUrl: input.baseUrl });

  // If they had already asked from the landing page, their request is answered.
  await db.waitlistSignup.updateMany({
    where: { email, invitedAt: null },
    data: { invitedAt: new Date() },
  });

  return { ...result, left: status.left - 1 };
}
