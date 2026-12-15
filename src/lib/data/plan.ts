import { db } from "@/lib/db";
import { getSettings, type InstanceSettings } from "@/lib/settings";
import {
  FEATURE_LABEL,
  FEATURE_REFUSAL,
  PAID_FEATURES,
  capFor,
  capRefusal,
  checkoutReference,
  planTier,
  tierAllows,
  upgradeUrl,
  type Countable,
  type PaidFeature,
  type PlanTier,
} from "@/lib/plan";

/**
 * One person's plan: which tier, what it caps, what it is using, and where to
 * go to change it. The rules are in src/lib/plan.ts; this is the part that
 * reads the database. userId first, like every content function, because the
 * counts are of one person's content.
 */

export type PlanUsage = { used: number; cap: number | null };

export type PlanSummary = {
  tier: PlanTier;
  /** Whether this instance tells plans apart at all. Off means everything is open. */
  limitsOn: boolean;
  /** The admin's own words for the price. Empty when it hasn't been set. */
  price: string;
  usage: Record<Countable, PlanUsage>;
  features: { key: PaidFeature; label: string; included: boolean }[];
  /** The Payment Link with this person on it. Empty when there is nothing to buy. */
  upgradeUrl: string;
  /** Stripe's customer portal. Only offered to someone who pays. */
  portalUrl: string;
};

async function tierFor(userId: string, settings: InstanceSettings): Promise<PlanTier> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { role: true, paidPlan: true },
  });
  if (!user) throw new Error("No such account.");
  return planTier(user, settings.planLimits);
}

async function countOf(userId: string, countable: Countable): Promise<number> {
  return countable === "applications"
    ? db.application.count({ where: { userId, archivedAt: null } })
    : db.resume.count({ where: { userId } });
}

export async function getPlan(userId: string): Promise<PlanSummary> {
  const settings = await getSettings();
  const tier = await tierFor(userId, settings);
  const caps = { applications: settings.planFreeApplications, resumes: settings.planFreeResumes };
  const [applications, resumes, user] = await Promise.all([
    countOf(userId, "applications"),
    countOf(userId, "resumes"),
    db.user.findUnique({ where: { id: userId }, select: { email: true, stripeCustomerId: true } }),
  ]);

  // Only someone on the free plan has something to buy, and only when the
  // owner has a Payment Link and the signing secret that seals the reference.
  const canBuy = tier === "free" && settings.stripePaymentLink && settings.stripeWebhookSecret;

  return {
    tier,
    limitsOn: settings.planLimits,
    price: settings.planPrice,
    usage: {
      applications: { used: applications, cap: capFor(tier, "applications", caps) },
      resumes: { used: resumes, cap: capFor(tier, "resumes", caps) },
    },
    features: PAID_FEATURES.map((key) => ({
      key,
      label: FEATURE_LABEL[key],
      included: tierAllows(tier, key),
    })),
    upgradeUrl: canBuy
      ? upgradeUrl(
          settings.stripePaymentLink,
          checkoutReference(userId, settings.stripeWebhookSecret),
          user?.email ?? "",
        )
      : "",
    portalUrl: user?.stripeCustomerId && settings.stripePortalLink ? settings.stripePortalLink : "",
  };
}

/** Whether this person's plan includes a paid feature. True everywhere limits are off. */
export async function planAllows(userId: string, feature: PaidFeature): Promise<boolean> {
  const settings = await getSettings();
  if (!settings.planLimits) return true;
  return tierAllows(await tierFor(userId, settings), feature);
}

/** Refuse a paid feature on the free plan, in words the person can act on. */
export async function assertPlanAllows(userId: string, feature: PaidFeature): Promise<void> {
  if (!(await planAllows(userId, feature))) throw new Error(FEATURE_REFUSAL[feature]);
}

/**
 * Refuse adding one more application or resume past the free plan's cap. Call
 * it before creating, never before editing: a cap holds the line on new
 * things and leaves everything that exists alone.
 */
export async function assertRoomFor(userId: string, countable: Countable, adding = 1): Promise<void> {
  const settings = await getSettings();
  if (!settings.planLimits) return;
  const cap = capFor(await tierFor(userId, settings), countable, {
    applications: settings.planFreeApplications,
    resumes: settings.planFreeResumes,
  });
  if (cap === null) return;
  const have = await countOf(userId, countable);
  if (have >= cap) throw new Error(capRefusal(countable, cap));
  // A batch that would cross the line partway is refused whole, before its
  // first write: the sample workspace half-loaded is worse than not loaded.
  if (have + adding > cap) {
    const noun = countable === "applications" ? "applications" : "resumes";
    throw new Error(
      `That adds ${adding} ${noun}, and the free plan here keeps up to ${cap}; you have ${have}. Archive or delete some, or upgrade under Settings → Plan.`,
    );
  }
}
