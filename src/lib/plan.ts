import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * The free and paid plans, as rules with no database in them.
 *
 * The whole scheme hangs off one admin toggle, Plan limits, and it is OFF by
 * default. Off, every account can do everything: that is what a self-hosted
 * instance for one person and their friends wants, and it is what every
 * instance did before plans existed. On, the instance is a hosted service and
 * accounts split three ways:
 *
 *   - unlimited: the owner and admins. Never capped, whatever billing says.
 *   - paid: a live Stripe subscription (User.paidPlan, which billing keeps).
 *   - free: everybody else. Capped by two counts, and without PAID_FEATURES.
 *
 * Caps and the price are Settings, not constants, because the instance owner
 * decides them and the one-variable rule forbids env vars for it. A cap of 0
 * means no cap, so turning limits on with nothing else set only moves the
 * paid features behind the plan.
 *
 * A cap refuses NEW things. It never hides, archives or deletes what someone
 * already has: a person over the cap after a lapse keeps every application and
 * resume, and only adding another waits for an upgrade or a clear-out.
 */

export type PlanTier = "unlimited" | "paid" | "free";

/**
 * What the paid plan adds. A feature not named here is free. The Plan screen
 * lists every entry as something money buys, so add a feature here when it
 * ships, not before. The jobs feed and push joined once both had shipped.
 *
 * What a gate stops is the work done on the instance's time: the feed is not
 * filled from boards and the hourly sweep sends no pushes. Nothing already
 * there is hidden, and a board watch still proposes roles into the inbox as
 * it always did, because that predates the feed and was free.
 */
export const PAID_FEATURES = ["serverPdf", "mailSweep", "hideBadge", "jobsFeed", "push"] as const;
export type PaidFeature = (typeof PAID_FEATURES)[number];

export const FEATURE_LABEL: Record<PaidFeature, string> = {
  serverPdf: "PDF made on the server, with an exact page count",
  mailSweep: "The mail sweep, which reads your inbox for replies on a schedule",
  hideBadge: "Published resumes without the Made with Hired line",
  jobsFeed: "The matched jobs feed, filled from the boards you watch and scored against Me",
  push: "Notifications on your phone: the morning summary, interview reminders and strong matches",
};

/** What a free account sees when it reaches for a paid feature. */
export const FEATURE_REFUSAL: Record<PaidFeature, string> = {
  serverPdf:
    "Server PDF is on the paid plan here. The print page still makes the same PDF from your browser: open the resume and use Print, then Save as PDF.",
  mailSweep: "The mail sweep is on the paid plan here. You can still ask for inbox_review by hand.",
  hideBadge: "Turning off the Made with Hired line is on the paid plan here.",
  jobsFeed:
    "The matched jobs feed is on the paid plan here. Watched boards still propose new roles that match each watch's filter into the inbox.",
  push: "Phone notifications are on the paid plan here. The email nudge and digest still go out.",
};

export type Countable = "applications" | "resumes";

export function planTier(
  user: { role: string; paidPlan: boolean },
  limitsOn: boolean,
): PlanTier {
  if (user.role === "SUPER_ADMIN" || user.role === "ADMIN") return "unlimited";
  if (!limitsOn) return "unlimited";
  return user.paidPlan ? "paid" : "free";
}

export function tierAllows(tier: PlanTier, _feature: PaidFeature): boolean {
  return tier !== "free";
}

/** The cap that applies to this tier, or null for none. */
export function capFor(
  tier: PlanTier,
  countable: Countable,
  caps: { applications: number; resumes: number },
): number | null {
  if (tier !== "free") return null;
  const cap = caps[countable];
  return cap > 0 ? cap : null;
}

/** The sentence a refusal carries, so the tool, the action and the screen say one thing. */
export function capRefusal(countable: Countable, cap: number): string {
  const noun = countable === "applications" ? "applications on the board" : "resumes";
  return `The free plan here keeps up to ${cap} ${noun}, and you're at ${cap}. Archive or delete one, or upgrade under Settings → Plan.`;
}

// ---------------------------------------------------------------------------
// The checkout reference
//
// The upgrade button opens the instance's Stripe Payment Link with a
// client_reference_id, which Stripe hands back on checkout.session.completed.
// That is what lets a member who is already here start paying without the owner
// linking them by hand. It cannot be the bare user id: anyone can open a
// Payment Link with any reference on it, and a forged one would bind a
// stranger's subscription to somebody else's account — whose cancellation
// would then decide their plan. So the reference carries an HMAC of the id
// under the webhook signing secret, which only this server holds.
//
// Stripe allows 200 characters of letters, digits, dashes and underscores; a
// cuid, an underscore and 32 hex characters fit.
// ---------------------------------------------------------------------------

function referenceMac(userId: string, secret: string): string {
  return createHmac("sha256", `hired-checkout:${secret}`).update(userId).digest("hex").slice(0, 32);
}

export function checkoutReference(userId: string, secret: string): string {
  return `${userId}_${referenceMac(userId, secret)}`;
}

/** The user id a reference names, or null when it was not minted here. */
export function readCheckoutReference(reference: string | null | undefined, secret: string): string | null {
  if (!reference || !secret) return null;
  const at = reference.lastIndexOf("_");
  if (at <= 0) return null;
  const userId = reference.slice(0, at);
  const given = Buffer.from(reference.slice(at + 1), "utf8");
  const expected = Buffer.from(referenceMac(userId, secret), "utf8");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return userId;
}

/** The Payment Link with this person's reference and address on it. */
export function upgradeUrl(paymentLink: string, reference: string, email: string): string {
  if (!paymentLink) return "";
  try {
    const url = new URL(paymentLink);
    url.searchParams.set("client_reference_id", reference);
    if (email) url.searchParams.set("prefilled_email", email);
    return url.toString();
  } catch {
    return "";
  }
}
