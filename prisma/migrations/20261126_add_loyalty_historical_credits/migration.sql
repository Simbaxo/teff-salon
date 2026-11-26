-- CreateEnum
CREATE TYPE "LoyaltyHistoricalImportStatus" AS ENUM ('APPROVED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "LoyaltyHistoricalCreditStatus" AS ENUM ('PENDING', 'APPLIED', 'REQUIRES_REVIEW', 'EXPIRED', 'SUPERSEDED');

-- CreateTable
CREATE TABLE "LoyaltyHistoricalImport" (
    "id" SERIAL NOT NULL,
    "programId" INTEGER NOT NULL DEFAULT 1,
    "status" "LoyaltyHistoricalImportStatus" NOT NULL DEFAULT 'APPROVED',
    "plannedLaunchAt" TIMESTAMP(3) NOT NULL,
    "windowStart" VARCHAR(10) NOT NULL,
    "windowEnd" VARCHAR(10) NOT NULL,
    "lookbackDays" INTEGER NOT NULL,
    "claimValidityDays" INTEGER NOT NULL DEFAULT 90,
    "claimExpiresAt" TIMESTAMP(3) NOT NULL,
    "programVersion" INTEGER NOT NULL,
    "minimumQualifyingPurchase" INTEGER NOT NULL,
    "stampsRequired" INTEGER NOT NULL,
    "maximumStampsPerDay" INTEGER NOT NULL,
    "stampInactivityDays" INTEGER NOT NULL,
    "rewardDiscountPercent" INTEGER NOT NULL,
    "rewardMaximumDiscount" INTEGER NOT NULL,
    "rewardMinimumPurchase" INTEGER NOT NULL,
    "rewardValidityDays" INTEGER NOT NULL,
    "protectTechnicianCommissions" BOOLEAN NOT NULL,
    "allowRewardAccumulation" BOOLEAN NOT NULL,
    "customersEvaluated" INTEGER NOT NULL,
    "salesEvaluated" INTEGER NOT NULL,
    "qualifyingCredits" INTEGER NOT NULL,
    "skippedSales" INTEGER NOT NULL,
    "ambiguousSales" INTEGER NOT NULL,
    "potentialRewards" INTEGER NOT NULL,
    "previewHash" VARCHAR(64) NOT NULL,
    "approvedByUserId" INTEGER NOT NULL,
    "approvalReason" TEXT NOT NULL,
    "approvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "supersededAt" TIMESTAMP(3),
    "supersededReason" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoyaltyHistoricalImport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoyaltyHistoricalCredit" (
    "id" SERIAL NOT NULL,
    "importId" INTEGER NOT NULL,
    "customerId" INTEGER NOT NULL,
    "saleId" INTEGER NOT NULL,
    "status" "LoyaltyHistoricalCreditStatus" NOT NULL DEFAULT 'PENDING',
    "visitDate" VARCHAR(10) NOT NULL,
    "visitedAt" TIMESTAMP(3) NOT NULL,
    "qualifyingAmount" INTEGER NOT NULL,
    "minimumQualifyingPurchase" INTEGER NOT NULL,
    "programVersion" INTEGER NOT NULL,
    "sourceFingerprint" VARCHAR(64) NOT NULL,
    "memberId" INTEGER,
    "stampId" INTEGER,
    "qualifyingVisitId" INTEGER,
    "appliedAt" TIMESTAMP(3),
    "reviewRequiredAt" TIMESTAMP(3),
    "reviewReason" TEXT,
    "expiredAt" TIMESTAMP(3),
    "supersededAt" TIMESTAMP(3),
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoyaltyHistoricalCredit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyHistoricalImport_idempotencyKey_key" ON "LoyaltyHistoricalImport"("idempotencyKey");

-- CreateIndex
CREATE INDEX "LoyaltyHistoricalImport_programId_status_idx" ON "LoyaltyHistoricalImport"("programId", "status");

-- CreateIndex
CREATE INDEX "LoyaltyHistoricalImport_approvedByUserId_approvedAt_idx" ON "LoyaltyHistoricalImport"("approvedByUserId", "approvedAt");

-- CreateIndex
CREATE INDEX "LoyaltyHistoricalImport_plannedLaunchAt_idx" ON "LoyaltyHistoricalImport"("plannedLaunchAt");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyHistoricalCredit_stampId_key" ON "LoyaltyHistoricalCredit"("stampId");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyHistoricalCredit_qualifyingVisitId_key" ON "LoyaltyHistoricalCredit"("qualifyingVisitId");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyHistoricalCredit_idempotencyKey_key" ON "LoyaltyHistoricalCredit"("idempotencyKey");

-- CreateIndex
CREATE INDEX "LoyaltyHistoricalCredit_customerId_status_idx" ON "LoyaltyHistoricalCredit"("customerId", "status");

-- CreateIndex
CREATE INDEX "LoyaltyHistoricalCredit_saleId_status_idx" ON "LoyaltyHistoricalCredit"("saleId", "status");

-- CreateIndex
CREATE INDEX "LoyaltyHistoricalCredit_memberId_status_idx" ON "LoyaltyHistoricalCredit"("memberId", "status");

-- CreateIndex
CREATE INDEX "LoyaltyHistoricalCredit_importId_status_idx" ON "LoyaltyHistoricalCredit"("importId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyHistoricalCredit_importId_customerId_saleId_key" ON "LoyaltyHistoricalCredit"("importId", "customerId", "saleId");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyHistoricalCredit_importId_customerId_visitDate_key" ON "LoyaltyHistoricalCredit"("importId", "customerId", "visitDate");

-- AddForeignKey
ALTER TABLE "LoyaltyHistoricalImport" ADD CONSTRAINT "LoyaltyHistoricalImport_programId_fkey" FOREIGN KEY ("programId") REFERENCES "LoyaltyProgram"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyHistoricalImport" ADD CONSTRAINT "LoyaltyHistoricalImport_approvedByUserId_fkey" FOREIGN KEY ("approvedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyHistoricalCredit" ADD CONSTRAINT "LoyaltyHistoricalCredit_importId_fkey" FOREIGN KEY ("importId") REFERENCES "LoyaltyHistoricalImport"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyHistoricalCredit" ADD CONSTRAINT "LoyaltyHistoricalCredit_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyHistoricalCredit" ADD CONSTRAINT "LoyaltyHistoricalCredit_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyHistoricalCredit" ADD CONSTRAINT "LoyaltyHistoricalCredit_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "LoyaltyMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyHistoricalCredit" ADD CONSTRAINT "LoyaltyHistoricalCredit_stampId_fkey" FOREIGN KEY ("stampId") REFERENCES "LoyaltyStamp"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyHistoricalCredit" ADD CONSTRAINT "LoyaltyHistoricalCredit_qualifyingVisitId_fkey" FOREIGN KEY ("qualifyingVisitId") REFERENCES "LoyaltyQualifyingVisit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Historical import integrity safeguards

-- Only one approved import batch per program.

CREATE UNIQUE INDEX "LoyaltyHistoricalImport_one_approved_idx"
ON "LoyaltyHistoricalImport" ("programId")
WHERE "status" = 'APPROVED';

-- Prevent duplicate applied credits across batches.

CREATE UNIQUE INDEX "LoyaltyHistoricalCredit_applied_sale_idx"
ON "LoyaltyHistoricalCredit" ("customerId", "saleId")
WHERE "status" = 'APPLIED';

CREATE UNIQUE INDEX "LoyaltyHistoricalCredit_applied_day_idx"
ON "LoyaltyHistoricalCredit" ("customerId", "visitDate")
WHERE "status" = 'APPLIED';

-- Validate the approved claim period.

ALTER TABLE "LoyaltyHistoricalImport"
ADD CONSTRAINT "LoyaltyHistoricalImport_claim_period_check"
CHECK (
    "claimValidityDays" = 90
    AND "claimExpiresAt" =
        "plannedLaunchAt" + INTERVAL '90 days'
);

-- Validate historical program configuration.

ALTER TABLE "LoyaltyHistoricalImport"
ADD CONSTRAINT "LoyaltyHistoricalImport_config_check"
CHECK (
    "programVersion" > 0
    AND "lookbackDays" = 30
    AND "minimumQualifyingPurchase" > 0
    AND "stampsRequired" = 5
    AND "maximumStampsPerDay" = 1
    AND "stampInactivityDays" > 0
    AND "rewardDiscountPercent" BETWEEN 1 AND 99
    AND "rewardMaximumDiscount" > 0
    AND "rewardMinimumPurchase" > 0
    AND "rewardValidityDays" BETWEEN 1 AND 3650
    AND "protectTechnicianCommissions" = TRUE
    AND "allowRewardAccumulation" = TRUE
);

-- Validate the approved historical calendar window.

ALTER TABLE "LoyaltyHistoricalImport"
ADD CONSTRAINT "LoyaltyHistoricalImport_window_check"
CHECK (
    "windowStart" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    AND "windowEnd" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    AND "windowEnd"::date - "windowStart"::date =
        "lookbackDays"
    AND "windowEnd"::date =
        (
          ("plannedLaunchAt" AT TIME ZONE 'UTC')
          AT TIME ZONE 'America/Bogota'
        )::date
);

-- Ensure summary counts reconcile.

ALTER TABLE "LoyaltyHistoricalImport"
ADD CONSTRAINT "LoyaltyHistoricalImport_summary_check"
CHECK (
    "customersEvaluated" >= 0
    AND "salesEvaluated" >= 0
    AND "qualifyingCredits" >= 0
    AND "skippedSales" >= 0
    AND "ambiguousSales" >= 0
    AND "potentialRewards" >= 0
    AND "salesEvaluated"::bigint =
        "qualifyingCredits"::bigint +
        "skippedSales"::bigint
    AND "ambiguousSales" <= "skippedSales"
    AND "potentialRewards" <=
        "qualifyingCredits" / "stampsRequired"
);

-- Require meaningful approval evidence.

ALTER TABLE "LoyaltyHistoricalImport"
ADD CONSTRAINT "LoyaltyHistoricalImport_approval_check"
CHECK (
    char_length(btrim("approvalReason"))
        BETWEEN 1 AND 1000
    AND "previewHash" ~ '^[a-f0-9]{64}$'
);

-- Preserve supersession evidence.

ALTER TABLE "LoyaltyHistoricalImport"
ADD CONSTRAINT "LoyaltyHistoricalImport_status_check"
CHECK (
    (
        "status" = 'APPROVED'
        AND "supersededAt" IS NULL
        AND "supersededReason" IS NULL
    )
    OR
    (
        "status" = 'SUPERSEDED'
        AND "supersededAt" IS NOT NULL
        AND "supersededAt" >= "approvedAt"
        AND "supersededReason" IS NOT NULL
        AND char_length(btrim("supersededReason"))
            BETWEEN 1 AND 1000
    )
);

-- Validate each historical credit snapshot.

ALTER TABLE "LoyaltyHistoricalCredit"
ADD CONSTRAINT "LoyaltyHistoricalCredit_eligibility_check"
CHECK (
    "qualifyingAmount" > 0
    AND "minimumQualifyingPurchase" > 0
    AND "qualifyingAmount" >= "minimumQualifyingPurchase"
    AND "programVersion" > 0
    AND "sourceFingerprint" ~ '^[a-f0-9]{64}$'
);

-- Ensure the historical visit date matches Colombia time.

ALTER TABLE "LoyaltyHistoricalCredit"
ADD CONSTRAINT "LoyaltyHistoricalCredit_visit_date_check"
CHECK (
    "visitDate" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    AND "visitDate"::date =
        (
          ("visitedAt" AT TIME ZONE 'UTC')
          AT TIME ZONE 'America/Bogota'
        )::date
);

-- Applied credits must reference persisted loyalty activity.
-- Unapplied credits cannot reference issued activity.

ALTER TABLE "LoyaltyHistoricalCredit"
ADD CONSTRAINT "LoyaltyHistoricalCredit_application_check"
CHECK (
    (
        "status" = 'APPLIED'
        AND "memberId" IS NOT NULL
        AND "stampId" IS NOT NULL
        AND "qualifyingVisitId" IS NOT NULL
        AND "appliedAt" IS NOT NULL
    )
    OR
    (
        "status" <> 'APPLIED'
        AND "memberId" IS NULL
        AND "stampId" IS NULL
        AND "qualifyingVisitId" IS NULL
        AND "appliedAt" IS NULL
    )
);

-- Require review evidence for blocked credits.

ALTER TABLE "LoyaltyHistoricalCredit"
ADD CONSTRAINT "LoyaltyHistoricalCredit_review_check"
CHECK (
    "status" <> 'REQUIRES_REVIEW'
    OR
    (
        "reviewRequiredAt" IS NOT NULL
        AND "reviewReason" IS NOT NULL
        AND char_length(btrim("reviewReason"))
            BETWEEN 1 AND 1000
    )
);

-- Require expiration and supersession timestamps.

ALTER TABLE "LoyaltyHistoricalCredit"
ADD CONSTRAINT "LoyaltyHistoricalCredit_expiration_check"
CHECK (
    (
        "status" = 'EXPIRED'
        AND "expiredAt" IS NOT NULL
    )
    OR
    (
        "status" <> 'EXPIRED'
        AND "expiredAt" IS NULL
    )
);

ALTER TABLE "LoyaltyHistoricalCredit"
ADD CONSTRAINT "LoyaltyHistoricalCredit_supersession_check"
CHECK (
    (
        "status" = 'SUPERSEDED'
        AND "supersededAt" IS NOT NULL
    )
    OR
    (
        "status" <> 'SUPERSEDED'
        AND "supersededAt" IS NULL
    )
);
