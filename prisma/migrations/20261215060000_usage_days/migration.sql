-- CreateTable
CREATE TABLE "UsageDay" (
    "day" DATE NOT NULL,
    "userId" TEXT NOT NULL,
    "toolCalls" INTEGER NOT NULL DEFAULT 0,
    "apiCalls" INTEGER NOT NULL DEFAULT 0,
    "pageViews" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "UsageDay_pkey" PRIMARY KEY ("day","userId")
);

-- CreateIndex
CREATE INDEX "UsageDay_userId_idx" ON "UsageDay"("userId");

-- AddForeignKey
ALTER TABLE "UsageDay" ADD CONSTRAINT "UsageDay_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

