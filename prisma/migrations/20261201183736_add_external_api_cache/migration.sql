-- CreateTable
CREATE TABLE "ExternalApiCache" (
    "cacheKey" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "payloadJson" JSONB NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExternalApiCache_pkey" PRIMARY KEY ("cacheKey")
);

-- CreateIndex
CREATE INDEX "ExternalApiCache_expiresAt_idx" ON "ExternalApiCache"("expiresAt");

-- CreateIndex
CREATE INDEX "ExternalApiCache_provider_idx" ON "ExternalApiCache"("provider");
