-- Beginner mode: one line in the briefing, off for everybody until they ask.
ALTER TABLE "Profile" ADD COLUMN "beginnerMode" BOOLEAN NOT NULL DEFAULT false;
