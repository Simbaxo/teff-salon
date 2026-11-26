import type {
  LoyaltyHistoricalImport,
  LoyaltyHistoricalCredit,
} from "@/generated/prisma/client";

import type { LoyaltyProgramConfig, LoyaltyMemberRecord } from "./types";

import { getLoyaltyLocalDate, addLoyaltyValidityDays } from "./dates";

type ClaimInput = {
  program: LoyaltyProgramConfig;
  member: LoyaltyMemberRecord;
  batch: LoyaltyHistoricalImport;
  credit: LoyaltyHistoricalCredit;
  now: Date;
};

function reject(reason: string, requiresOwnerReview = false) {
  return {
    eligible: false as const,
    reason,
    requiresOwnerReview,
  };
}

export function evaluateHistoricalClaimEligibility(input: ClaimInput) {
  const { program, member, batch, credit, now } = input;

  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_INVALID_HISTORICAL_CLAIM_TIMESTAMP");
  }

  // Never issue historical benefits while
  // the program is inactive or paused.

  if (program.status !== "ACTIVE") {
    return reject("PROGRAM_NOT_ACTIVE");
  }

  if (
    !program.launchedAt ||
    !program.historicalImportedAt ||
    program.launchedAt > now
  ) {
    return reject("INVALID_PROGRAM_LIFECYCLE", true);
  }

  if (member.status !== "ACTIVE") {
    return reject("MEMBER_NOT_ACTIVE");
  }

  // Require verified enrollment and recorded consent.

  if (
    !member.verifiedPhone ||
    !member.phoneVerifiedAt ||
    !member.termsAcceptedAt ||
    !member.termsVersion ||
    !member.privacyPolicyAcceptedAt ||
    !member.privacyPolicyVersion
  ) {
    return reject("MEMBER_VERIFICATION_REQUIRED");
  }

  if (
    member.enrolledAt > now ||
    member.phoneVerifiedAt > now ||
    member.termsAcceptedAt > now ||
    member.privacyPolicyAcceptedAt > now
  ) {
    return reject("INVALID_MEMBERSHIP_TIMESTAMP", true);
  }

  // The approved credit must belong to
  // the verified customer's existing identity.

  if (
    credit.customerId !== member.customerId ||
    credit.importId !== batch.id ||
    batch.programId !== program.id
  ) {
    return reject("HISTORICAL_IDENTITY_MISMATCH", true);
  }

  if (batch.status !== "APPROVED") {
    return reject("IMPORT_NOT_APPROVED");
  }

  if (credit.status !== "PENDING") {
    return reject("CREDIT_NOT_PENDING");
  }

  // The actual launch must occur on the
  // approved Colombia-local launch date.

  if (
    getLoyaltyLocalDate(program.launchedAt) !==
    getLoyaltyLocalDate(batch.plannedLaunchAt)
  ) {
    return reject("HISTORICAL_LAUNCH_DATE_MISMATCH", true);
  }

  if (program.historicalImportedAt.getTime() !== batch.approvedAt.getTime()) {
    return reject("HISTORICAL_APPROVAL_MISMATCH", true);
  }

  // Validate the approved 90-day claim deadline.

  const expectedDeadline = addLoyaltyValidityDays(batch.plannedLaunchAt, 90);

  if (
    batch.claimValidityDays !== 90 ||
    batch.claimExpiresAt.getTime() !== expectedDeadline.getTime()
  ) {
    return reject("INVALID_HISTORICAL_CLAIM_DEADLINE", true);
  }

  if (member.enrolledAt >= batch.claimExpiresAt) {
    return reject("HISTORICAL_CLAIM_EXPIRED");
  }

  if (member.enrolledAt < program.launchedAt) {
    return reject("INVALID_HISTORICAL_ENROLLMENT_DATE", true);
  }

  // This automatic application path is
  // intended for timely enrollment claims.

  if (now >= batch.claimExpiresAt) {
    return reject("HISTORICAL_CLAIM_REQUIRES_REVIEW", true);
  }

  // Verify the original historical calendar window.

  if (
    credit.visitDate < batch.windowStart ||
    credit.visitDate >= batch.windowEnd ||
    credit.visitedAt >= program.launchedAt ||
    getLoyaltyLocalDate(credit.visitedAt) !== credit.visitDate
  ) {
    return reject("INVALID_HISTORICAL_VISIT_DATE", true);
  }

  // Preserve the approved financial snapshot.

  if (
    credit.programVersion !== batch.programVersion ||
    credit.minimumQualifyingPurchase !== batch.minimumQualifyingPurchase ||
    credit.qualifyingAmount < batch.minimumQualifyingPurchase ||
    !Number.isSafeInteger(credit.qualifyingAmount) ||
    !/^[a-f0-9]{64}$/.test(credit.sourceFingerprint)
  ) {
    return reject("INVALID_HISTORICAL_FINANCIAL_SNAPSHOT", true);
  }

  // Pending credits must not already reference
  // persisted loyalty activity.

  if (
    credit.memberId !== null ||
    credit.stampId !== null ||
    credit.qualifyingVisitId !== null ||
    credit.appliedAt !== null
  ) {
    return reject("HISTORICAL_CREDIT_INCONSISTENT", true);
  }

  // Do not silently substitute different reward
  // conditions for the OWNER-approved policy.

  const approvedPolicyMatches =
    program.historicalLookbackDays === batch.lookbackDays &&
    program.minimumQualifyingPurchase === batch.minimumQualifyingPurchase &&
    program.stampsRequired === batch.stampsRequired &&
    program.maximumStampsPerDay === batch.maximumStampsPerDay &&
    program.stampInactivityDays === batch.stampInactivityDays &&
    program.rewardDiscountPercent === batch.rewardDiscountPercent &&
    program.rewardMaximumDiscount === batch.rewardMaximumDiscount &&
    program.rewardMinimumPurchase === batch.rewardMinimumPurchase &&
    program.rewardValidityDays === batch.rewardValidityDays &&
    program.protectTechnicianCommissions ===
      batch.protectTechnicianCommissions &&
    program.allowRewardAccumulation === batch.allowRewardAccumulation;

  if (!approvedPolicyMatches) {
    return reject("HISTORICAL_POLICY_MISMATCH", true);
  }

  return {
    eligible: true as const,
    reason: null,
    requiresOwnerReview: false,
  };
}
