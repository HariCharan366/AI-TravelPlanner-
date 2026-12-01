-- AlterTable
ALTER TABLE "TripGenerationMetadata" ADD COLUMN     "cacheHit" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "criticIssues" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "criticPassed" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "fallbackUsed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "providerUsed" TEXT NOT NULL DEFAULT 'rule-based',
ADD COLUMN     "retriesCount" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "AiUsageDailyCounter" (
    "dateKey" TEXT NOT NULL,
    "requestCount" INTEGER NOT NULL DEFAULT 0,
    "tokensEst" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiUsageDailyCounter_pkey" PRIMARY KEY ("dateKey")
);

-- CreateTable
CREATE TABLE "AiResponseCache" (
    "cacheKey" TEXT NOT NULL,
    "providerUsed" TEXT NOT NULL,
    "payloadJson" JSONB NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiResponseCache_pkey" PRIMARY KEY ("cacheKey")
);

-- CreateIndex
CREATE INDEX "AiResponseCache_expiresAt_idx" ON "AiResponseCache"("expiresAt");
