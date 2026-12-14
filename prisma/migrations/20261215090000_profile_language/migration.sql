-- The language of the app's frame. Empty is the browser's own. See src/lib/i18n.ts.
ALTER TABLE "Profile" ADD COLUMN "language" TEXT NOT NULL DEFAULT '';
