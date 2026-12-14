-- Plan limits: whether a billed person's subscription is live right now.
ALTER TABLE "User" ADD COLUMN "paidPlan" BOOLEAN NOT NULL DEFAULT false;

-- Anyone already billed and active was entitled when they were last synced.
UPDATE "User" SET "paidPlan" = true WHERE "stripeCustomerId" <> '' AND "isActive" = true;

-- The "Made with Hired" line on a published resume.
ALTER TABLE "Resume" ADD COLUMN "showBadge" BOOLEAN NOT NULL DEFAULT true;
