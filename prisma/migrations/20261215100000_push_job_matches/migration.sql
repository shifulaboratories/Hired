-- A push when the jobs feed finds a strong match. On by default, like the other two.
ALTER TABLE "PushPreference" ADD COLUMN "jobMatches" BOOLEAN NOT NULL DEFAULT true;
