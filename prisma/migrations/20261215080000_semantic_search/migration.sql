-- Search by meaning on the person's own embeddings key. See src/lib/data/semantic.ts.
-- Row-level security for both tables comes from hired_apply_tenant_policies() at boot.

-- CreateTable
CREATE TABLE "SemanticSearch" (
    "userId" TEXT NOT NULL,
    "baseUrl" TEXT NOT NULL DEFAULT 'https://api.openai.com/v1',
    "apiKey" TEXT NOT NULL DEFAULT '',
    "model" TEXT NOT NULL DEFAULT 'text-embedding-3-small',
    "dimensions" INTEGER NOT NULL DEFAULT 0,
    "indexedAt" TIMESTAMP(3),
    "lastError" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SemanticSearch_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "MeChunk" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "recordId" TEXT NOT NULL,
    "chunk" INTEGER NOT NULL,
    "hash" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "subtitle" TEXT NOT NULL DEFAULT '',
    "text" TEXT NOT NULL,
    "vector" BYTEA NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MeChunk_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MeChunk_userId_idx" ON "MeChunk"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "MeChunk_userId_kind_recordId_chunk_key" ON "MeChunk"("userId", "kind", "recordId", "chunk");

-- AddForeignKey
ALTER TABLE "SemanticSearch" ADD CONSTRAINT "SemanticSearch_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeChunk" ADD CONSTRAINT "MeChunk_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

