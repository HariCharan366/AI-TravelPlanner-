-- CreateEnum
CREATE TYPE "IntercityTransportMode" AS ENUM ('AUTO', 'TRAIN', 'BUS', 'FLIGHT');

-- AlterTable
ALTER TABLE "Trip" ADD COLUMN     "intercityTransportMode" "IntercityTransportMode" NOT NULL DEFAULT 'AUTO';
