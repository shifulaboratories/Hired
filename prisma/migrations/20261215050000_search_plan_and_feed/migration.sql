-- CreateEnum
CREATE TYPE "FeedStatus" AS ENUM ('NEW', 'SAVED', 'DISMISSED', 'CAPTURED');

-- CreateTable
CREATE TABLE "SearchPlan" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "titles" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "locations" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "companies" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "salaryFloor" INTEGER,
    "salaryCurrency" TEXT NOT NULL DEFAULT '',
    "weeklyApplications" INTEGER NOT NULL DEFAULT 0,
    "weeklyOutreach" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SearchPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeedItem" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "watchId" TEXT,
    "provider" "BoardProvider" NOT NULL,
    "externalId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "url" TEXT NOT NULL DEFAULT '',
    "location" TEXT NOT NULL DEFAULT '',
    "workMode" TEXT NOT NULL DEFAULT '',
    "salaryRange" TEXT NOT NULL DEFAULT '',
    "salaryMin" INTEGER,
    "salaryMax" INTEGER,
    "salaryCurrency" TEXT NOT NULL DEFAULT '',
    "postedAt" TIMESTAMP(3),
    "description" TEXT NOT NULL DEFAULT '',
    "score" INTEGER NOT NULL DEFAULT 0,
    "reasons" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "onFile" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "missing" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "belowFloor" BOOLEAN NOT NULL DEFAULT false,
    "status" "FeedStatus" NOT NULL DEFAULT 'NEW',
    "applicationId" TEXT,
    "foundAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "FeedItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobLease" (
    "name" TEXT NOT NULL,
    "lockedUntil" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedBy" TEXT NOT NULL DEFAULT '',
    "lastRunAt" TIMESTAMP(3),
    "lastError" TEXT NOT NULL DEFAULT '',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobLease_pkey" PRIMARY KEY ("name")
);

-- CreateIndex
CREATE UNIQUE INDEX "SearchPlan_userId_key" ON "SearchPlan"("userId");

-- CreateIndex
CREATE INDEX "FeedItem_userId_status_score_idx" ON "FeedItem"("userId", "status", "score");

-- CreateIndex
CREATE INDEX "FeedItem_userId_foundAt_idx" ON "FeedItem"("userId", "foundAt");

-- CreateIndex
CREATE INDEX "FeedItem_companyId_idx" ON "FeedItem"("companyId");

-- CreateIndex
CREATE INDEX "FeedItem_watchId_idx" ON "FeedItem"("watchId");

-- CreateIndex
CREATE UNIQUE INDEX "FeedItem_userId_provider_externalId_key" ON "FeedItem"("userId", "provider", "externalId");

-- AddForeignKey
ALTER TABLE "SearchPlan" ADD CONSTRAINT "SearchPlan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeedItem" ADD CONSTRAINT "FeedItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeedItem" ADD CONSTRAINT "FeedItem_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeedItem" ADD CONSTRAINT "FeedItem_watchId_fkey" FOREIGN KEY ("watchId") REFERENCES "CompanyWatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

