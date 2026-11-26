import type {
  Prisma,
  LoyaltyReward,
  LoyaltyRedemption,
  LoyaltyAuditLog,
} from "@/generated/prisma/client";

import { loadLoyaltyRedemptionEligibility } from "./redemption-eligibility";

import { persistLoyaltyRedemption } from "./redemption-persistence";

import { consumeLoyaltyReward } from "./reward-consumption";

import { recordLoyaltyRedemptionAudit } from "./redemption-audit";

import {
  calculateLoyaltyCheckoutFinancials,
  type LoyaltyCheckoutFinancialSummary,
} from "./discounts";

import type { LoyaltyProgramConfig, LoyaltyMemberRecord } from "./types";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type RedeemLoyaltyRewardInput = {
  program: LoyaltyProgramConfig;
  member: LoyaltyMemberRecord;

  customerId: number;
  saleId: number;
  requestedRewardId: number;
  recordedByUserId: number;

  // Trusted server-calculated financial values.
  subtotal: number;
  eligibleSubtotal: number;
  regularDiscountTotal: number;

  // The amounts already applied to the checkout.
  expectedLoyaltyDiscount: number;
  expectedProtectedCommissionBaseAmount: number;

  now: Date;
};

export type RedeemLoyaltyRewardResult = {
  redemption: LoyaltyRedemption;
  reward: LoyaltyReward;
  audit: LoyaltyAuditLog;
  financials: LoyaltyCheckoutFinancialSummary;
};

function isValidId(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER
  );
}

function isValidMoney(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value >= 0 && value <= MAX_DATABASE_INTEGER
  );
}

// Finalize a loyalty redemption within an
// existing checkout transaction.
//
// Required preconditions:
// - Staff authorization has been verified.
// - Program and membership locks are held.
// - Customer identity has been verified.
// - Sale ownership and financial attribution
//   have been validated.
// - Sale and payment records belong to the
//   same surrounding transaction.
//
// Any error must roll back the surrounding
// checkout transaction.
//
// This service never opens or commits its
// own independent transaction.
export async function redeemLoyaltyReward(
  tx: Prisma.TransactionClient,
  input: RedeemLoyaltyRewardInput,
): Promise<RedeemLoyaltyRewardResult> {
  const {
    program,
    member,
    customerId,
    saleId,
    requestedRewardId,
    recordedByUserId,
    subtotal,
    eligibleSubtotal,
    regularDiscountTotal,
    expectedLoyaltyDiscount,
    expectedProtectedCommissionBaseAmount,
    now,
  } = input;

  // Validate redemption identity.
  if (
    !isValidId(customerId) ||
    !isValidId(member.id) ||
    !isValidId(saleId) ||
    !isValidId(requestedRewardId) ||
    !isValidId(recordedByUserId)
  ) {
    throw new Error("LOYALTY_INVALID_REDEMPTION_IDENTITY");
  }

  if (member.customerId !== customerId) {
    throw new Error("LOYALTY_REDEMPTION_MEMBER_MISMATCH");
  }

  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_INVALID_REDEMPTION_TIMESTAMP");
  }

  // Validate trusted checkout financial values.
  if (
    !isValidMoney(subtotal) ||
    !isValidMoney(eligibleSubtotal) ||
    !isValidMoney(regularDiscountTotal) ||
    !isValidMoney(expectedLoyaltyDiscount) ||
    !isValidMoney(expectedProtectedCommissionBaseAmount) ||
    subtotal === 0 ||
    eligibleSubtotal === 0 ||
    eligibleSubtotal > subtotal ||
    expectedLoyaltyDiscount === 0 ||
    expectedLoyaltyDiscount > eligibleSubtotal ||
    expectedProtectedCommissionBaseAmount > expectedLoyaltyDiscount
  ) {
    throw new Error("LOYALTY_INVALID_REDEMPTION_FINANCIALS");
  }

  // The current sale must already exist
  // within the surrounding transaction.
  const sale = await tx.sale.findUnique({
    where: {
      id: saleId,
    },
    select: {
      id: true,
      subtotal: true,
      discountTotal: true,
      finalTotal: true,
    },
  });

  if (!sale) {
    throw new Error("LOYALTY_REDEMPTION_SALE_NOT_FOUND");
  }

  if (sale.subtotal !== subtotal) {
    throw new Error("LOYALTY_REDEMPTION_SALE_SUBTOTAL_MISMATCH");
  }

  // Do not reapply a previously persisted
  // redemption through this write service.
  //
  // Completed checkout retries must be
  // handled by the checkout idempotency layer.
  const existingRedemption = await tx.loyaltyRedemption.findUnique({
    where: {
      saleId,
    },
  });

  if (existingRedemption) {
    throw new Error("LOYALTY_REDEMPTION_SALE_ALREADY_PROCESSED");
  }

  // Revalidate the requested reward using
  // current protected transaction state.
  //
  // The current sale is excluded from the
  // customer's previous purchase history.
  const eligibility = await loadLoyaltyRedemptionEligibility(tx, {
    program,
    member,
    customerId,
    saleId,
    requestedRewardId,
    eligibleSubtotal,
    regularDiscountTotal,
    now,
  });

  if (!eligibility.success) {
    throw new Error(`LOYALTY_REDEMPTION_REJECTED:${eligibility.reason}`);
  }

  const { preview } = eligibility.data;

  // Prevent a stale checkout preview from
  // applying different financial terms.
  if (
    preview.rewardId !== requestedRewardId ||
    preview.discountAmount !== expectedLoyaltyDiscount ||
    preview.protectedCommissionBaseAmount !==
      expectedProtectedCommissionBaseAmount
  ) {
    throw new Error("LOYALTY_REDEMPTION_PREVIEW_MISMATCH");
  }

  // Calculate the complete checkout totals
  // using the verified commission policy.
  const financialCalculation = calculateLoyaltyCheckoutFinancials({
    subtotal,
    regularDiscountTotal,
    loyaltyDiscountTotal: preview.discountAmount,
    protectedCommissionBaseAmount: preview.protectedCommissionBaseAmount,
  });

  if (!financialCalculation.success) {
    throw new Error(
      `LOYALTY_REDEMPTION_FINANCIAL_REJECTED:${financialCalculation.reason}`,
    );
  }

  const financials = financialCalculation.data;

  // Verify that the persisted sale reflects
  // the approved reward discount.
  if (
    sale.discountTotal !== financials.discountTotal ||
    sale.finalTotal !== financials.finalTotal
  ) {
    throw new Error("LOYALTY_REDEMPTION_SALE_FINANCIAL_MISMATCH");
  }

  // Persist the immutable redemption snapshot.
  const persistence = await persistLoyaltyRedemption(tx, {
    saleId,
    recordedByUserId,
    preview,
    redeemedAt: now,
  });

  if (persistence.duplicate) {
    throw new Error("LOYALTY_UNEXPECTED_DUPLICATE_REDEMPTION");
  }

  // Consume the reward.
  const consumption = await consumeLoyaltyReward(tx, {
    redemptionId: persistence.record.id,
    memberId: member.id,
    customerId,
    rewardId: preview.rewardId,
  });

  if (consumption.duplicate) {
    throw new Error("LOYALTY_UNEXPECTED_DUPLICATE_CONSUMPTION");
  }

  // Create the immutable redemption audit.
  const audit = await recordLoyaltyRedemptionAudit(tx, {
    redemptionId: persistence.record.id,
    memberId: member.id,
    customerId,
    rewardId: preview.rewardId,
  });

  if (audit.duplicate) {
    throw new Error("LOYALTY_UNEXPECTED_DUPLICATE_REDEMPTION_AUDIT");
  }

  return {
    redemption: persistence.record,
    reward: consumption.reward,
    audit: audit.record,
    financials,
  };
}
