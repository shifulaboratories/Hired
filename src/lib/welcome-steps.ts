/**
 * The first-hour wizard's steps, in order. A plain module rather than an
 * export of the wizard, because the page is a server component and a constant
 * read from a "use client" file arrives there as a client reference, not as
 * the array.
 */
export const WIZARD_STEPS = ["resume", "roles", "targets", "tracker", "assistant", "finish"] as const;
export type WizardStep = (typeof WIZARD_STEPS)[number];
