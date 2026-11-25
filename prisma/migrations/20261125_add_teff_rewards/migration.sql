BEGIN;

-- CreateEnum
CREATE TYPE "LoyaltyProgramStatus" AS ENUM ('DRAFT', 'ACTIVE', 'PAUSED');

-- CreateEnum
CREATE TYPE "LoyaltyMemberStatus" AS ENUM ('ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "LoyaltyStampStatus" AS ENUM ('AVAILABLE', 'CONSUMED', 'EXPIRED', 'REVERSED');

-- CreateEnum
CREATE TYPE "LoyaltyStampSource" AS ENUM ('CHECKOUT', 'HISTORICAL_IMPORT', 'MANUAL_ADJUSTMENT');

-- CreateEnum
CREATE TYPE "LoyaltyRewardType" AS ENUM ('WELCOME', 'VISIT_MILESTONE', 'MANUAL');

-- CreateEnum
CREATE TYPE "LoyaltyRewardStatus" AS ENUM ('AVAILABLE', 'REDEEMED', 'EXPIRED', 'REVOKED');

-- CreateEnum
CREATE TYPE "LoyaltyRedemptionStatus" AS ENUM ('COMPLETED', 'REVERSED', 'REQUIRES_REVIEW');

-- CreateEnum
CREATE TYPE "LoyaltyAuditAction" AS ENUM ('PROGRAM_CREATED', 'PROGRAM_UPDATED', 'PROGRAM_ACTIVATED', 'PROGRAM_PAUSED', 'MEMBER_ENROLLED', 'MEMBER_SUSPENDED', 'MEMBER_REACTIVATED', 'CONSENT_UPDATED', 'PHONE_VERIFIED', 'STAMP_EARNED', 'STAMP_CONSUMED', 'STAMP_EXPIRED', 'STAMP_REVERSED', 'REWARD_ISSUED', 'REWARD_REDEEMED', 'REWARD_EXPIRED', 'REWARD_REVOKED', 'REWARD_RESTORED', 'REDEMPTION_REVERSED', 'HISTORICAL_IMPORT', 'MANUAL_ADJUSTMENT', 'REVIEW_REQUIRED');

-- CreateEnum
CREATE TYPE "LoyaltyNotificationType" AS ENUM ('WELCOME', 'STAMP_EARNED', 'REWARD_UNLOCKED', 'REWARD_EXPIRING_7_DAYS', 'REWARD_EXPIRING_1_DAY', 'STAMPS_EXPIRING_30_DAYS');

-- CreateEnum
CREATE TYPE "LoyaltyNotificationChannel" AS ENUM ('DIGITAL_CARD', 'WHATSAPP');

-- CreateEnum
CREATE TYPE "LoyaltyNotificationStatus" AS ENUM ('PENDING', 'PROCESSING', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "LoyaltyVerificationStatus" AS ENUM ('PENDING', 'VERIFIED', 'EXPIRED', 'LOCKED', 'CANCELLED');

-- CreateTable
CREATE TABLE "LoyaltyProgram" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "name" TEXT NOT NULL DEFAULT 'TEFF Rewards',
    "status" "LoyaltyProgramStatus" NOT NULL DEFAULT 'DRAFT',
    "minimumQualifyingPurchase" INTEGER NOT NULL DEFAULT 60000,
    "stampsRequired" INTEGER NOT NULL DEFAULT 5,
    "maximumStampsPerDay" INTEGER NOT NULL DEFAULT 1,
    "stampInactivityDays" INTEGER NOT NULL DEFAULT 365,
    "rewardDiscountPercent" INTEGER NOT NULL DEFAULT 20,
    "rewardMaximumDiscount" INTEGER NOT NULL DEFAULT 40000,
    "rewardMinimumPurchase" INTEGER NOT NULL DEFAULT 60000,
    "rewardValidityDays" INTEGER NOT NULL DEFAULT 60,
    "maximumRedemptionsPerDay" INTEGER NOT NULL DEFAULT 1,
    "welcomeDiscountEnabled" BOOLEAN NOT NULL DEFAULT true,
    "welcomeDiscountPercent" INTEGER NOT NULL DEFAULT 10,
    "welcomeMaximumDiscount" INTEGER NOT NULL DEFAULT 20000,
    "welcomeMinimumPurchase" INTEGER NOT NULL DEFAULT 60000,
    "welcomeValidityDays" INTEGER NOT NULL DEFAULT 30,
    "protectTechnicianCommissions" BOOLEAN NOT NULL DEFAULT true,
    "allowDiscountStacking" BOOLEAN NOT NULL DEFAULT false,
    "earnStampsOnRedemption" BOOLEAN NOT NULL DEFAULT true,
    "allowRewardAccumulation" BOOLEAN NOT NULL DEFAULT true,
    "historicalLookbackDays" INTEGER NOT NULL DEFAULT 30,
    "historicalImportedAt" TIMESTAMP(3),
    "digitalNotificationsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "whatsappNotificationsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "launchedAt" TIMESTAMP(3),
    "pausedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoyaltyProgram_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoyaltyMember" (
    "id" SERIAL NOT NULL,
    "customerId" INTEGER NOT NULL,
    "status" "LoyaltyMemberStatus" NOT NULL DEFAULT 'ACTIVE',
    "verifiedPhone" TEXT,
    "phoneVerifiedAt" TIMESTAMP(3),
    "enrolledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastQualifyingVisitAt" TIMESTAMP(3),
    "termsAcceptedAt" TIMESTAMP(3),
    "termsVersion" TEXT,
    "privacyPolicyAcceptedAt" TIMESTAMP(3),
    "privacyPolicyVersion" TEXT,
    "whatsappConsent" BOOLEAN NOT NULL DEFAULT false,
    "whatsappConsentUpdatedAt" TIMESTAMP(3),
    "suspendedAt" TIMESTAMP(3),
    "suspensionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoyaltyMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoyaltyStamp" (
    "id" SERIAL NOT NULL,
    "memberId" INTEGER NOT NULL,
    "saleId" INTEGER,
    "rewardId" INTEGER,
    "status" "LoyaltyStampStatus" NOT NULL DEFAULT 'AVAILABLE',
    "source" "LoyaltyStampSource" NOT NULL,
    "visitDate" VARCHAR(10) NOT NULL,
    "qualifyingAmount" INTEGER NOT NULL,
    "minimumQualifyingPurchase" INTEGER NOT NULL,
    "programVersion" INTEGER NOT NULL,
    "earnedAt" TIMESTAMP(3) NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "consumedAt" TIMESTAMP(3),
    "expiredAt" TIMESTAMP(3),
    "reversedAt" TIMESTAMP(3),
    "reason" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoyaltyStamp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoyaltyReward" (
    "id" SERIAL NOT NULL,
    "memberId" INTEGER NOT NULL,
    "type" "LoyaltyRewardType" NOT NULL,
    "status" "LoyaltyRewardStatus" NOT NULL DEFAULT 'AVAILABLE',
    "discountPercent" INTEGER NOT NULL,
    "maximumDiscount" INTEGER NOT NULL,
    "minimumPurchase" INTEGER NOT NULL,
    "protectTechnicianCommissions" BOOLEAN NOT NULL,
    "programVersion" INTEGER NOT NULL,
    "requiredStamps" INTEGER NOT NULL DEFAULT 0,
    "earnedAt" TIMESTAMP(3) NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "validityDays" INTEGER NOT NULL,
    "redeemedAt" TIMESTAMP(3),
    "expiredAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "reason" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoyaltyReward_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoyaltyRedemption" (
    "id" SERIAL NOT NULL,
    "memberId" INTEGER NOT NULL,
    "rewardId" INTEGER NOT NULL,
    "saleId" INTEGER NOT NULL,
    "status" "LoyaltyRedemptionStatus" NOT NULL DEFAULT 'COMPLETED',
    "redemptionDate" VARCHAR(10) NOT NULL,
    "eligibleSubtotal" INTEGER NOT NULL,
    "discountPercent" INTEGER NOT NULL,
    "maximumDiscount" INTEGER NOT NULL,
    "minimumPurchase" INTEGER NOT NULL,
    "discountAmount" INTEGER NOT NULL,
    "finalEligibleAmount" INTEGER NOT NULL,
    "protectedCommissionBaseAmount" INTEGER NOT NULL,
    "programVersion" INTEGER NOT NULL,
    "rewardExpiresAt" TIMESTAMP(3) NOT NULL,
    "recordedByUserId" INTEGER NOT NULL,
    "redeemedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reversedAt" TIMESTAMP(3),
    "reversalReason" TEXT,
    "reviewReason" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoyaltyRedemption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoyaltyAuditLog" (
    "id" SERIAL NOT NULL,
    "programId" INTEGER NOT NULL DEFAULT 1,
    "memberId" INTEGER,
    "action" "LoyaltyAuditAction" NOT NULL,
    "actorUserId" INTEGER,
    "entityType" TEXT NOT NULL,
    "entityId" INTEGER,
    "description" TEXT NOT NULL,
    "reason" TEXT,
    "previousState" JSONB,
    "newState" JSONB,
    "metadata" JSONB,
    "programVersion" INTEGER NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoyaltyAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoyaltyVerification" (
    "id" TEXT NOT NULL,
    "memberId" INTEGER,
    "phone" TEXT NOT NULL,
    "status" "LoyaltyVerificationStatus" NOT NULL DEFAULT 'PENDING',
    "codeHash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "consumedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "providerMessageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoyaltyVerification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoyaltySession" (
    "id" TEXT NOT NULL,
    "memberId" INTEGER NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "verifiedPhone" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "revocationReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoyaltySession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoyaltyNotification" (
    "id" SERIAL NOT NULL,
    "memberId" INTEGER NOT NULL,
    "rewardId" INTEGER,
    "stampId" INTEGER,
    "type" "LoyaltyNotificationType" NOT NULL,
    "channel" "LoyaltyNotificationChannel" NOT NULL,
    "status" "LoyaltyNotificationStatus" NOT NULL DEFAULT 'PENDING',
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "actionUrl" TEXT,
    "recipientPhone" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "scheduledFor" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "nextAttemptAt" TIMESTAMP(3),
    "lockedAt" TIMESTAMP(3),
    "lockToken" TEXT,
    "providerMessageId" TEXT,
    "sentAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "readAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "lastError" TEXT,
    "cancellationReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoyaltyNotification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyMember_customerId_key" ON "LoyaltyMember"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyMember_verifiedPhone_key" ON "LoyaltyMember"("verifiedPhone");

-- CreateIndex
CREATE INDEX "LoyaltyMember_status_idx" ON "LoyaltyMember"("status");

-- CreateIndex
CREATE INDEX "LoyaltyMember_lastQualifyingVisitAt_idx" ON "LoyaltyMember"("lastQualifyingVisitAt");

-- CreateIndex
CREATE INDEX "LoyaltyMember_enrolledAt_idx" ON "LoyaltyMember"("enrolledAt");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyStamp_idempotencyKey_key" ON "LoyaltyStamp"("idempotencyKey");

-- CreateIndex
CREATE INDEX "LoyaltyStamp_memberId_visitDate_idx" ON "LoyaltyStamp"("memberId", "visitDate");

-- CreateIndex
CREATE INDEX "LoyaltyStamp_memberId_status_earnedAt_idx" ON "LoyaltyStamp"("memberId", "status", "earnedAt");

-- CreateIndex
CREATE INDEX "LoyaltyStamp_status_earnedAt_idx" ON "LoyaltyStamp"("status", "earnedAt");

-- CreateIndex
CREATE INDEX "LoyaltyStamp_saleId_idx" ON "LoyaltyStamp"("saleId");

-- CreateIndex
CREATE INDEX "LoyaltyStamp_rewardId_idx" ON "LoyaltyStamp"("rewardId");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyStamp_memberId_saleId_key" ON "LoyaltyStamp"("memberId", "saleId");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyStamp_id_memberId_key" ON "LoyaltyStamp"("id", "memberId");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyReward_idempotencyKey_key" ON "LoyaltyReward"("idempotencyKey");

-- CreateIndex
CREATE INDEX "LoyaltyReward_memberId_status_expiresAt_idx" ON "LoyaltyReward"("memberId", "status", "expiresAt");

-- CreateIndex
CREATE INDEX "LoyaltyReward_memberId_type_idx" ON "LoyaltyReward"("memberId", "type");

-- CreateIndex
CREATE INDEX "LoyaltyReward_status_expiresAt_idx" ON "LoyaltyReward"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyReward_id_memberId_key" ON "LoyaltyReward"("id", "memberId");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyRedemption_saleId_key" ON "LoyaltyRedemption"("saleId");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyRedemption_idempotencyKey_key" ON "LoyaltyRedemption"("idempotencyKey");

-- CreateIndex
CREATE INDEX "LoyaltyRedemption_memberId_redemptionDate_idx" ON "LoyaltyRedemption"("memberId", "redemptionDate");

-- CreateIndex
CREATE INDEX "LoyaltyRedemption_memberId_status_idx" ON "LoyaltyRedemption"("memberId", "status");

-- CreateIndex
CREATE INDEX "LoyaltyRedemption_rewardId_status_idx" ON "LoyaltyRedemption"("rewardId", "status");

-- CreateIndex
CREATE INDEX "LoyaltyRedemption_recordedByUserId_idx" ON "LoyaltyRedemption"("recordedByUserId");

-- CreateIndex
CREATE INDEX "LoyaltyRedemption_status_redeemedAt_idx" ON "LoyaltyRedemption"("status", "redeemedAt");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyAuditLog_idempotencyKey_key" ON "LoyaltyAuditLog"("idempotencyKey");

-- CreateIndex
CREATE INDEX "LoyaltyAuditLog_programId_createdAt_idx" ON "LoyaltyAuditLog"("programId", "createdAt");

-- CreateIndex
CREATE INDEX "LoyaltyAuditLog_memberId_createdAt_idx" ON "LoyaltyAuditLog"("memberId", "createdAt");

-- CreateIndex
CREATE INDEX "LoyaltyAuditLog_actorUserId_createdAt_idx" ON "LoyaltyAuditLog"("actorUserId", "createdAt");

-- CreateIndex
CREATE INDEX "LoyaltyAuditLog_action_createdAt_idx" ON "LoyaltyAuditLog"("action", "createdAt");

-- CreateIndex
CREATE INDEX "LoyaltyAuditLog_entityType_entityId_idx" ON "LoyaltyAuditLog"("entityType", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyVerification_providerMessageId_key" ON "LoyaltyVerification"("providerMessageId");

-- CreateIndex
CREATE INDEX "LoyaltyVerification_phone_createdAt_idx" ON "LoyaltyVerification"("phone", "createdAt");

-- CreateIndex
CREATE INDEX "LoyaltyVerification_phone_status_idx" ON "LoyaltyVerification"("phone", "status");

-- CreateIndex
CREATE INDEX "LoyaltyVerification_status_expiresAt_idx" ON "LoyaltyVerification"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "LoyaltyVerification_memberId_idx" ON "LoyaltyVerification"("memberId");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltySession_tokenHash_key" ON "LoyaltySession"("tokenHash");

-- CreateIndex
CREATE INDEX "LoyaltySession_memberId_expiresAt_idx" ON "LoyaltySession"("memberId", "expiresAt");

-- CreateIndex
CREATE INDEX "LoyaltySession_memberId_revokedAt_idx" ON "LoyaltySession"("memberId", "revokedAt");

-- CreateIndex
CREATE INDEX "LoyaltySession_expiresAt_idx" ON "LoyaltySession"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyNotification_idempotencyKey_key" ON "LoyaltyNotification"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyNotification_providerMessageId_key" ON "LoyaltyNotification"("providerMessageId");

-- CreateIndex
CREATE INDEX "LoyaltyNotification_memberId_channel_createdAt_idx" ON "LoyaltyNotification"("memberId", "channel", "createdAt");

-- CreateIndex
CREATE INDEX "LoyaltyNotification_memberId_channel_readAt_idx" ON "LoyaltyNotification"("memberId", "channel", "readAt");

-- CreateIndex
CREATE INDEX "LoyaltyNotification_status_scheduledFor_idx" ON "LoyaltyNotification"("status", "scheduledFor");

-- CreateIndex
CREATE INDEX "LoyaltyNotification_status_nextAttemptAt_idx" ON "LoyaltyNotification"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "LoyaltyNotification_rewardId_type_idx" ON "LoyaltyNotification"("rewardId", "type");

-- CreateIndex
CREATE INDEX "LoyaltyNotification_stampId_type_idx" ON "LoyaltyNotification"("stampId", "type");

-- CreateIndex
CREATE INDEX "LoyaltyNotification_lockedAt_idx" ON "LoyaltyNotification"("lockedAt");

-- AddForeignKey
ALTER TABLE "LoyaltyMember" ADD CONSTRAINT "LoyaltyMember_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyStamp" ADD CONSTRAINT "LoyaltyStamp_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "LoyaltyMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyStamp" ADD CONSTRAINT "LoyaltyStamp_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyStamp" ADD CONSTRAINT "LoyaltyStamp_rewardId_memberId_fkey" FOREIGN KEY ("rewardId", "memberId") REFERENCES "LoyaltyReward"("id", "memberId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyReward" ADD CONSTRAINT "LoyaltyReward_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "LoyaltyMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyRedemption" ADD CONSTRAINT "LoyaltyRedemption_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "LoyaltyMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyRedemption" ADD CONSTRAINT "LoyaltyRedemption_rewardId_memberId_fkey" FOREIGN KEY ("rewardId", "memberId") REFERENCES "LoyaltyReward"("id", "memberId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyRedemption" ADD CONSTRAINT "LoyaltyRedemption_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyRedemption" ADD CONSTRAINT "LoyaltyRedemption_recordedByUserId_fkey" FOREIGN KEY ("recordedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyAuditLog" ADD CONSTRAINT "LoyaltyAuditLog_programId_fkey" FOREIGN KEY ("programId") REFERENCES "LoyaltyProgram"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyAuditLog" ADD CONSTRAINT "LoyaltyAuditLog_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "LoyaltyMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyAuditLog" ADD CONSTRAINT "LoyaltyAuditLog_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyVerification" ADD CONSTRAINT "LoyaltyVerification_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "LoyaltyMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltySession" ADD CONSTRAINT "LoyaltySession_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "LoyaltyMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyNotification" ADD CONSTRAINT "LoyaltyNotification_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "LoyaltyMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyNotification" ADD CONSTRAINT "LoyaltyNotification_rewardId_memberId_fkey" FOREIGN KEY ("rewardId", "memberId") REFERENCES "LoyaltyReward"("id", "memberId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyNotification" ADD CONSTRAINT "LoyaltyNotification_stampId_memberId_fkey" FOREIGN KEY ("stampId", "memberId") REFERENCES "LoyaltyStamp"("id", "memberId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ======================================================
-- TEFF REWARDS: DATABASE INTEGRITY CONSTRAINTS
-- ======================================================

-- Only one program configuration may exist.
ALTER TABLE "LoyaltyProgram"
ADD CONSTRAINT "LoyaltyProgram_singleton_check"
CHECK ("id" = 1);

-- Only one non-reversed stamp per member per calendar day.
CREATE UNIQUE INDEX "LoyaltyStamp_member_active_day_key"
ON "LoyaltyStamp" ("memberId", "visitDate")
WHERE "status" IN ('AVAILABLE', 'CONSUMED', 'EXPIRED');

-- Only one effective reward redemption per member per day.
CREATE UNIQUE INDEX "LoyaltyRedemption_member_active_day_key"
ON "LoyaltyRedemption" ("memberId", "redemptionDate")
WHERE "status" IN ('COMPLETED', 'REQUIRES_REVIEW');

-- Prevent multiple effective redemptions of the same reward.
CREATE UNIQUE INDEX "LoyaltyRedemption_active_reward_key"
ON "LoyaltyRedemption" ("rewardId")
WHERE "status" IN ('COMPLETED', 'REQUIRES_REVIEW');

-- Only one lifetime welcome reward per membership.
CREATE UNIQUE INDEX "LoyaltyReward_member_welcome_key"
ON "LoyaltyReward" ("memberId")
WHERE "type" = 'WELCOME';

-- Validate program configuration.
ALTER TABLE "LoyaltyProgram"
ADD CONSTRAINT "LoyaltyProgram_configuration_check"
CHECK (
    "minimumQualifyingPurchase" > 0
    AND "stampsRequired" > 0
    AND "maximumStampsPerDay" = 1
    AND "stampInactivityDays" > 0
    AND "rewardDiscountPercent" BETWEEN 1 AND 100
    AND "rewardMaximumDiscount" > 0
    AND "rewardMinimumPurchase" > 0
    AND "rewardValidityDays" > 0
    AND "maximumRedemptionsPerDay" = 1
    AND "welcomeDiscountPercent" BETWEEN 1 AND 100
    AND "welcomeMaximumDiscount" > 0
    AND "welcomeMinimumPurchase" > 0
    AND "welcomeValidityDays" > 0
    AND "historicalLookbackDays" >= 0
    AND "version" > 0
);

-- Validate stamp financial snapshots.
ALTER TABLE "LoyaltyStamp"
ADD CONSTRAINT "LoyaltyStamp_amounts_check"
CHECK (
    "qualifyingAmount" >= 0
    AND "minimumQualifyingPurchase" > 0
    AND "programVersion" > 0
    AND (
        "source" = 'MANUAL_ADJUSTMENT'
        OR (
            "saleId" IS NOT NULL
            AND "qualifyingAmount" >= "minimumQualifyingPurchase"
        )
    )
);

-- Validate reward terms.
ALTER TABLE "LoyaltyReward"
ADD CONSTRAINT "LoyaltyReward_terms_check"
CHECK (
    "discountPercent" BETWEEN 1 AND 100
    AND "maximumDiscount" > 0
    AND "minimumPurchase" > 0
    AND "requiredStamps" >= 0
    AND "validityDays" > 0
    AND "programVersion" > 0
    AND "expiresAt" > "earnedAt"
    AND (
        "type" <> 'WELCOME'
        OR "requiredStamps" = 0
    )
    AND (
        "type" <> 'VISIT_MILESTONE'
        OR "requiredStamps" > 0
    )
);

-- Validate redemption financial reconciliation.
ALTER TABLE "LoyaltyRedemption"
ADD CONSTRAINT "LoyaltyRedemption_amounts_check"
CHECK (
    "eligibleSubtotal" > 0
    AND "discountPercent" BETWEEN 1 AND 100
    AND "maximumDiscount" > 0
    AND "minimumPurchase" > 0
    AND "eligibleSubtotal" >= "minimumPurchase"
    AND "discountAmount" > 0
    AND "discountAmount" <= "maximumDiscount"
    AND "discountAmount" <= "eligibleSubtotal"
    AND "discountAmount" = LEAST(
        "maximumDiscount",
        ROUND(
            "eligibleSubtotal"::numeric
            * "discountPercent" / 100
        )
    )
    AND "finalEligibleAmount" =
        "eligibleSubtotal" - "discountAmount"
    AND "protectedCommissionBaseAmount" >= 0
    AND "protectedCommissionBaseAmount" <= "discountAmount"
    AND "programVersion" > 0
);

-- Validate verification attempt limits.
ALTER TABLE "LoyaltyVerification"
ADD CONSTRAINT "LoyaltyVerification_attempts_check"
CHECK (
    "attempts" >= 0
    AND "maxAttempts" > 0
    AND "attempts" <= "maxAttempts"
    AND "expiresAt" > "createdAt"
);

-- Validate notification attempt limits.
ALTER TABLE "LoyaltyNotification"
ADD CONSTRAINT "LoyaltyNotification_attempts_check"
CHECK (
    "attempts" >= 0
    AND "maxAttempts" > 0
    AND "attempts" <= "maxAttempts"
);

-- Validate customer session expiration.
ALTER TABLE "LoyaltySession"
ADD CONSTRAINT "LoyaltySession_expiration_check"
CHECK (
    "expiresAt" > "createdAt"
);

-- ======================================================
-- TEFF REWARDS: APPEND-ONLY AUDIT PROTECTION
-- ======================================================

-- Reject modifications to existing loyalty audit records.
CREATE FUNCTION "prevent_loyalty_audit_mutation"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION
        'TEFF Rewards audit records are append-only.'
        USING ERRCODE = '55000';

    RETURN NULL;
END;
$$;

-- Prevent updates and deletions.
CREATE TRIGGER "LoyaltyAuditLog_prevent_mutation"
BEFORE UPDATE OR DELETE
ON "LoyaltyAuditLog"
FOR EACH ROW
EXECUTE FUNCTION "prevent_loyalty_audit_mutation"();

-- Prevent removing the entire audit history through TRUNCATE.
CREATE TRIGGER "LoyaltyAuditLog_prevent_truncate"
BEFORE TRUNCATE
ON "LoyaltyAuditLog"
FOR EACH STATEMENT
EXECUTE FUNCTION "prevent_loyalty_audit_mutation"();

-- ======================================================
-- TEFF REWARDS: DATE AND SNAPSHOT INTEGRITY
-- ======================================================

-- Validate Colombia-local calendar dates.
ALTER TABLE "LoyaltyStamp"
ADD CONSTRAINT "LoyaltyStamp_visit_date_check"
CHECK (
    "visitDate" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    AND "visitDate" = TO_CHAR(
        "visitDate"::date,
        'YYYY-MM-DD'
    )
);

ALTER TABLE "LoyaltyRedemption"
ADD CONSTRAINT "LoyaltyRedemption_date_check"
CHECK (
    "redemptionDate" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    AND "redemptionDate" = TO_CHAR(
        "redemptionDate"::date,
        'YYYY-MM-DD'
    )
);

-- Preserve the original terms of issued rewards.
CREATE FUNCTION "protect_loyalty_reward_terms"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF ROW(
        NEW."memberId",
        NEW."type",
        NEW."discountPercent",
        NEW."maximumDiscount",
        NEW."minimumPurchase",
        NEW."protectTechnicianCommissions",
        NEW."programVersion",
        NEW."requiredStamps",
        NEW."earnedAt",
        NEW."issuedAt",
        NEW."expiresAt",
        NEW."validityDays",
        NEW."idempotencyKey",
        NEW."createdAt"
    ) IS DISTINCT FROM ROW(
        OLD."memberId",
        OLD."type",
        OLD."discountPercent",
        OLD."maximumDiscount",
        OLD."minimumPurchase",
        OLD."protectTechnicianCommissions",
        OLD."programVersion",
        OLD."requiredStamps",
        OLD."earnedAt",
        OLD."issuedAt",
        OLD."expiresAt",
        OLD."validityDays",
        OLD."idempotencyKey",
        OLD."createdAt"
    ) THEN
        RAISE EXCEPTION
            'TEFF Rewards issued reward terms are immutable.'
            USING ERRCODE = '55000';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "LoyaltyReward_protect_terms"
BEFORE UPDATE
ON "LoyaltyReward"
FOR EACH ROW
EXECUTE FUNCTION "protect_loyalty_reward_terms"();

-- Preserve original redemption financial snapshots.
CREATE FUNCTION "protect_loyalty_redemption_snapshot"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF ROW(
        NEW."memberId",
        NEW."rewardId",
        NEW."saleId",
        NEW."redemptionDate",
        NEW."eligibleSubtotal",
        NEW."discountPercent",
        NEW."maximumDiscount",
        NEW."minimumPurchase",
        NEW."discountAmount",
        NEW."finalEligibleAmount",
        NEW."protectedCommissionBaseAmount",
        NEW."programVersion",
        NEW."rewardExpiresAt",
        NEW."recordedByUserId",
        NEW."redeemedAt",
        NEW."idempotencyKey",
        NEW."createdAt"
    ) IS DISTINCT FROM ROW(
        OLD."memberId",
        OLD."rewardId",
        OLD."saleId",
        OLD."redemptionDate",
        OLD."eligibleSubtotal",
        OLD."discountPercent",
        OLD."maximumDiscount",
        OLD."minimumPurchase",
        OLD."discountAmount",
        OLD."finalEligibleAmount",
        OLD."protectedCommissionBaseAmount",
        OLD."programVersion",
        OLD."rewardExpiresAt",
        OLD."recordedByUserId",
        OLD."redeemedAt",
        OLD."idempotencyKey",
        OLD."createdAt"
    ) THEN
        RAISE EXCEPTION
            'TEFF Rewards redemption financial snapshots are immutable.'
            USING ERRCODE = '55000';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "LoyaltyRedemption_protect_snapshot"
BEFORE UPDATE
ON "LoyaltyRedemption"
FOR EACH ROW
EXECUTE FUNCTION "protect_loyalty_redemption_snapshot"();

COMMIT;