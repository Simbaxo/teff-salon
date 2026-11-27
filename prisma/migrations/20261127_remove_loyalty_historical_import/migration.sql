-- Prevent removal of historical imports
-- while historical records still exist.

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM "LoyaltyHistoricalCredit"
    ) OR EXISTS (
        SELECT 1 FROM "LoyaltyHistoricalImport"
    ) THEN
        RAISE EXCEPTION
            'Historical import records exist. Review before migration.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM "LoyaltyStamp"
        WHERE "source" = 'HISTORICAL_IMPORT'
    ) OR EXISTS (
        SELECT 1 FROM "LoyaltyQualifyingVisit"
        WHERE "source" = 'HISTORICAL_IMPORT'
    ) THEN
        RAISE EXCEPTION
            'Historical loyalty activity exists. Review before migration.';
    END IF;
END $$;

-- DropForeignKey
ALTER TABLE "LoyaltyHistoricalImport" DROP CONSTRAINT "LoyaltyHistoricalImport_programId_fkey";

-- DropForeignKey
ALTER TABLE "LoyaltyHistoricalImport" DROP CONSTRAINT "LoyaltyHistoricalImport_approvedByUserId_fkey";

-- DropForeignKey
ALTER TABLE "LoyaltyHistoricalCredit" DROP CONSTRAINT "LoyaltyHistoricalCredit_importId_fkey";

-- DropForeignKey
ALTER TABLE "LoyaltyHistoricalCredit" DROP CONSTRAINT "LoyaltyHistoricalCredit_customerId_fkey";

-- DropForeignKey
ALTER TABLE "LoyaltyHistoricalCredit" DROP CONSTRAINT "LoyaltyHistoricalCredit_saleId_fkey";

-- DropForeignKey
ALTER TABLE "LoyaltyHistoricalCredit" DROP CONSTRAINT "LoyaltyHistoricalCredit_memberId_fkey";

-- DropForeignKey
ALTER TABLE "LoyaltyHistoricalCredit" DROP CONSTRAINT "LoyaltyHistoricalCredit_stampId_fkey";

-- DropForeignKey
ALTER TABLE "LoyaltyHistoricalCredit" DROP CONSTRAINT "LoyaltyHistoricalCredit_qualifyingVisitId_fkey";

-- AlterTable
ALTER TABLE "LoyaltyProgram" DROP COLUMN "historicalImportedAt",
DROP COLUMN "historicalLookbackDays";

-- DropTable
DROP TABLE "LoyaltyHistoricalImport";

-- DropTable
DROP TABLE "LoyaltyHistoricalCredit";

-- DropEnum
DROP TYPE "LoyaltyHistoricalImportStatus";

-- DropEnum
DROP TYPE "LoyaltyHistoricalCreditStatus";
