-- Hired is self-hosted only: no billing, no plan limits, no waitlist.
--
-- The stored settings behind those features go. They have to: a key the app no
-- longer declares shows up under Custom on the Configuration screen with its
-- value in the open, and two of these are Stripe secrets.
DELETE FROM "Setting" WHERE "key" IN (
  'stripe_secret_key',
  'stripe_webhook_secret',
  'stripe_payment_link',
  'stripe_portal_link',
  'plan_limits',
  'plan_free_applications',
  'plan_free_resumes',
  'plan_price',
  'friend_invites',
  'landing_url'
);

-- "WaitlistSignup", "User"."stripeCustomerId", "User"."paidPlan" and
-- "Invite"."stripeCustomerId" are deliberately left where they are. Nothing
-- reads or writes them any more, every column has a default, and dropping them
-- would delete the addresses of people who asked for access with no way back.
