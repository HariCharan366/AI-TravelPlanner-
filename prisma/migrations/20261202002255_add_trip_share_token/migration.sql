-- AlterTable
ALTER TABLE "Trip" ADD COLUMN     "shareCreatedAt" TIMESTAMP(3),
ADD COLUMN     "shareEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "shareToken" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Trip_shareToken_key" ON "Trip"("shareToken");
