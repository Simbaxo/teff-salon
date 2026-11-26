-- TEFF Rewards: Persistent OWNER review cases.
-- Only new review case database objects are included.

BEGIN;

CREATE TYPE "LoyaltyReviewCaseType" AS ENUM ('REDEEMED_REWARD_INVALIDATED', 'PARTIAL_REFUND', 'WELCOME_REFUND_VERIFICATION', 'REWARD_RESTORATION_BLOCKED', 'INCONSISTENT_ACTIVITY', 'AMBIGUOUS_CUSTOMER_ATTRIBUTION', 'MANUAL_STAMP_REVIEW');

CREATE TYPE "LoyaltyReviewCaseStatus" AS ENUM ('PENDING', 'RESOLVED', 'DISMISSED');

CREATE TABLE "LoyaltyReviewCase" (
    "id" SERIAL NOT NULL,
    "programId" INTEGER NOT NULL DEFAULT 1,
    "memberId" INTEGER,
    "saleId" INTEGER NOT NULL,
    "rewardId" INTEGER,
    "stampId" INTEGER,
    "redemptionId" INTEGER,
    "type" "LoyaltyReviewCaseType" NOT NULL,
    "status" "LoyaltyReviewCaseStatus" NOT NULL DEFAULT 'PENDING',
    "reason" TEXT NOT NULL,
    "metadata" JSONB,
    "programVersion" INTEGER NOT NULL,
    "createdByUserId" INTEGER,
    "resolvedByUserId" INTEGER,
    "resolvedAt" TIMESTAMP(3),
    "resolutionNote" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoyaltyReviewCase_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LoyaltyReviewCase_idempotencyKey_key" ON "LoyaltyReviewCase"("idempotencyKey");

CREATE INDEX "LoyaltyReviewCase_status_createdAt_idx" ON "LoyaltyReviewCase"("status", "createdAt");

CREATE INDEX "LoyaltyReviewCase_memberId_status_idx" ON "LoyaltyReviewCase"("memberId", "status");

CREATE INDEX "LoyaltyReviewCase_saleId_idx" ON "LoyaltyReviewCase"("saleId");

CREATE INDEX "LoyaltyReviewCase_rewardId_memberId_idx" ON "LoyaltyReviewCase"("rewardId", "memberId");

CREATE INDEX "LoyaltyReviewCase_stampId_memberId_idx" ON "LoyaltyReviewCase"("stampId", "memberId");

CREATE INDEX "LoyaltyReviewCase_redemptionId_memberId_idx" ON "LoyaltyReviewCase"("redemptionId", "memberId");

CREATE INDEX "LoyaltyReviewCase_type_status_idx" ON "LoyaltyReviewCase"("type", "status");

CREATE INDEX "LoyaltyReviewCase_createdByUserId_idx" ON "LoyaltyReviewCase"("createdByUserId");

CREATE INDEX "LoyaltyReviewCase_resolvedByUserId_idx" ON "LoyaltyReviewCase"("resolvedByUserId");

CREATE UNIQUE INDEX "LoyaltyRedemption_id_memberId_key" ON "LoyaltyRedemption"("id", "memberId");

ALTER TABLE "LoyaltyReviewCase" ADD CONSTRAINT "LoyaltyReviewCase_programId_fkey" FOREIGN KEY ("programId") REFERENCES "LoyaltyProgram"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LoyaltyReviewCase" ADD CONSTRAINT "LoyaltyReviewCase_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "LoyaltyMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LoyaltyReviewCase" ADD CONSTRAINT "LoyaltyReviewCase_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LoyaltyReviewCase" ADD CONSTRAINT "LoyaltyReviewCase_rewardId_memberId_fkey" FOREIGN KEY ("rewardId", "memberId") REFERENCES "LoyaltyReward"("id", "memberId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LoyaltyReviewCase" ADD CONSTRAINT "LoyaltyReviewCase_stampId_memberId_fkey" FOREIGN KEY ("stampId", "memberId") REFERENCES "LoyaltyStamp"("id", "memberId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LoyaltyReviewCase" ADD CONSTRAINT "LoyaltyReviewCase_redemptionId_memberId_fkey" FOREIGN KEY ("redemptionId", "memberId") REFERENCES "LoyaltyRedemption"("id", "memberId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LoyaltyReviewCase" ADD CONSTRAINT "LoyaltyReviewCase_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LoyaltyReviewCase" ADD CONSTRAINT "LoyaltyReviewCase_resolvedByUserId_fkey" FOREIGN KEY ("resolvedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Additional integrity constraints.

ALTER TABLE "LoyaltyReviewCase"
ADD CONSTRAINT "LoyaltyReviewCase_program_check"
CHECK (
  "programId" = 1
  AND "programVersion" > 0
);

ALTER TABLE "LoyaltyReviewCase"
ADD CONSTRAINT "LoyaltyReviewCase_reason_check"
CHECK (
  char_length(btrim("reason")) BETWEEN 1 AND 500
);

ALTER TABLE "LoyaltyReviewCase"
ADD CONSTRAINT "LoyaltyReviewCase_identity_check"
CHECK (
  "memberId" IS NOT NULL
  OR (
    "type" = 'AMBIGUOUS_CUSTOMER_ATTRIBUTION'
    AND "rewardId" IS NULL
    AND "stampId" IS NULL
    AND "redemptionId" IS NULL
  )
);

ALTER TABLE "LoyaltyReviewCase"
ADD CONSTRAINT "LoyaltyReviewCase_resolution_check"
CHECK (
  (
    "status" = 'PENDING'
    AND "resolvedByUserId" IS NULL
    AND "resolvedAt" IS NULL
    AND "resolutionNote" IS NULL
  )
  OR
  (
    "status" IN ('RESOLVED', 'DISMISSED')
    AND "resolvedByUserId" IS NOT NULL
    AND "resolvedAt" IS NOT NULL
    AND "resolutionNote" IS NOT NULL
    AND char_length(btrim("resolutionNote"))
      BETWEEN 1 AND 1000
    AND "resolvedAt" >= "createdAt"
  )
);

ALTER TABLE "LoyaltyReviewCase"
ADD CONSTRAINT "LoyaltyReviewCase_metadata_check"
CHECK (
  "metadata" IS NULL
  OR jsonb_typeof("metadata") = 'object'
);

ALTER TABLE "LoyaltyReviewCase"
ADD CONSTRAINT "LoyaltyReviewCase_idempotency_check"
CHECK (
  char_length(btrim("idempotencyKey"))
    BETWEEN 1 AND 255
);

-- Protect original review evidence and terminal statuses.

CREATE FUNCTION teff_protect_loyalty_review_case()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION
      'Loyalty review cases cannot be deleted';
  END IF;

  IF ROW(
    NEW."id",
    NEW."programId",
    NEW."memberId",
    NEW."saleId",
    NEW."rewardId",
    NEW."stampId",
    NEW."redemptionId",
    NEW."type",
    NEW."reason",
    NEW."metadata",
    NEW."programVersion",
    NEW."createdByUserId",
    NEW."idempotencyKey",
    NEW."createdAt"
  ) IS DISTINCT FROM ROW(
    OLD."id",
    OLD."programId",
    OLD."memberId",
    OLD."saleId",
    OLD."rewardId",
    OLD."stampId",
    OLD."redemptionId",
    OLD."type",
    OLD."reason",
    OLD."metadata",
    OLD."programVersion",
    OLD."createdByUserId",
    OLD."idempotencyKey",
    OLD."createdAt"
  ) THEN
    RAISE EXCEPTION
      'Original loyalty review case details are immutable';
  END IF;

  IF OLD."status" <> 'PENDING' THEN
    RAISE EXCEPTION
      'Closed loyalty review cases are immutable';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "LoyaltyReviewCase_protect_history"
BEFORE UPDATE OR DELETE
ON "LoyaltyReviewCase"
FOR EACH ROW
EXECUTE FUNCTION teff_protect_loyalty_review_case();

CREATE FUNCTION teff_prevent_loyalty_review_truncate()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION
    'Loyalty review cases cannot be truncated';
END;
$$;

CREATE TRIGGER "LoyaltyReviewCase_prevent_truncate"
BEFORE TRUNCATE
ON "LoyaltyReviewCase"
FOR EACH STATEMENT
EXECUTE FUNCTION teff_prevent_loyalty_review_truncate();

COMMIT;
