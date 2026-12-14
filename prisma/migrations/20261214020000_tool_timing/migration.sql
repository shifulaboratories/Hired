-- How long each tool call took: tool name, milliseconds, whether it failed.
CREATE TABLE "ToolTiming" (
    "id" TEXT NOT NULL,
    "tool" TEXT NOT NULL,
    "ms" INTEGER NOT NULL,
    "ok" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ToolTiming_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ToolTiming_createdAt_idx" ON "ToolTiming"("createdAt");
CREATE INDEX "ToolTiming_tool_createdAt_idx" ON "ToolTiming"("tool", "createdAt");
