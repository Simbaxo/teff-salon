import type { Prisma } from "@/generated/prisma/client";

import {
  loadLoyaltyCustomerPurchaseHistory,
  type LoyaltyCustomerPurchaseHistory,
} from "./customer-purchase-history";

import { loadLoyaltyRefundEvidence } from "./refund-evidence";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyRefundAwareHistoryInput = {
  memberId: number;
  customerId: number;

  // Original sale being evaluated for
  // welcome reward restoration.
  refundedSaleId: number;

  now: Date;
};

export type LoyaltyRefundAwareHistoryResult = {
  status:
    | "ELIGIBLE_AFTER_REFUND"
    | "EXISTING_CUSTOMER"
    | "REQUIRES_OWNER_REVIEW";

  customerId: number;
  memberId: number;
  refundedSaleId: number;

  purchaseHistory: LoyaltyCustomerPurchaseHistory | null;

  reviewReason: string | null;
};

function isValidId(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER
  );
}

function isValidDate(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime());
}

// Evaluate remaining customer purchase history
// after a documented full loyalty reversal.
//
// Required preconditions:
// - Program and membership locks are held.
// - Customer ownership has been verified.
// - Financial refund reconciliation must be
//   independently established before restoration.
//
// This is a read-only eligibility evaluator.
// It does not authorize financial refunds,
// restore rewards or modify customer history.
export async function loadRefundAwareLoyaltyPurchaseHistory(
  tx: Prisma.TransactionClient,
  input: LoyaltyRefundAwareHistoryInput,
): Promise<LoyaltyRefundAwareHistoryResult> {
  const { memberId, customerId, refundedSaleId, now } = input;

  if (
    !isValidId(memberId) ||
    !isValidId(customerId) ||
    !isValidId(refundedSaleId)
  ) {
    throw new Error("LOYALTY_INVALID_REFUND_HISTORY_IDENTITY");
  }

  if (!isValidDate(now)) {
    throw new Error("LOYALTY_INVALID_REFUND_HISTORY_TIMESTAMP");
  }

  const result: LoyaltyRefundAwareHistoryResult = {
    status: "REQUIRES_OWNER_REVIEW",

    memberId,
    customerId,
    refundedSaleId,

    purchaseHistory: null,
    reviewReason: null,
  };

  // Verify that the supplied membership
  // belongs to the customer.
  const member = await tx.loyaltyMember.findUnique({
    where: {
      id: memberId,
    },

    select: {
      id: true,
      customerId: true,
      status: true,
    },
  });

  if (!member || member.id !== memberId || member.customerId !== customerId) {
    throw new Error("LOYALTY_REFUND_HISTORY_MEMBER_MISMATCH");
  }

  if (member.status !== "ACTIVE") {
    return {
      ...result,

      reviewReason: "MEMBER_NOT_ACTIVE",
    };
  }

  // A sale must have matching immutable
  // full-reversal evidence before exclusion.
  const evidence = await loadLoyaltyRefundEvidence(tx, {
    memberId,
    saleId: refundedSaleId,
    now,
  });

  if (evidence.status !== "VERIFIED_FULL_REVERSAL") {
    return {
      ...result,

      reviewReason: evidence.reviewReason ?? "FULL_REFUND_EVIDENCE_REQUIRED",
    };
  }

  // Verify the original reward was
  // a welcome reward, not a milestone.
  if (evidence.rewardId === null) {
    throw new Error("LOYALTY_REFUND_HISTORY_MISSING_REWARD");
  }

  const reward = await tx.loyaltyReward.findUnique({
    where: {
      id_memberId: {
        id: evidence.rewardId,
        memberId,
      },
    },
  });

  if (
    !reward ||
    reward.id !== evidence.rewardId ||
    reward.memberId !== memberId
  ) {
    throw new Error("LOYALTY_REFUND_HISTORY_REWARD_MISMATCH");
  }

  if (
    reward.type !== "WELCOME" ||
    reward.requiredStamps !== 0 ||
    reward.protectTechnicianCommissions !== false
  ) {
    return {
      ...result,

      reviewReason: "REFUNDED_REWARD_IS_NOT_VALID_WELCOME_REWARD",
    };
  }

  // Original welcome eligibility cannot
  // be extended through a refund.
  if (!isValidDate(reward.expiresAt)) {
    throw new Error("LOYALTY_INVALID_REFUND_HISTORY_REWARD_EXPIRATION");
  }

  if (now >= reward.expiresAt) {
    return {
      ...result,

      reviewReason: "ORIGINAL_WELCOME_REWARD_EXPIRED",
    };
  }

  // Exclude only the explicitly verified
  // original refunded sale.
  //
  // All other purchases remain subject
  // to the existing history rules.
  const purchaseHistory = await loadLoyaltyCustomerPurchaseHistory(tx, {
    customerId,
    excludeSaleId: refundedSaleId,
  });

  if (purchaseHistory.customerId !== customerId) {
    throw new Error("LOYALTY_REFUND_HISTORY_CUSTOMER_MISMATCH");
  }

  if (purchaseHistory.status === "REQUIRES_REVIEW") {
    return {
      ...result,

      purchaseHistory,

      reviewReason: "REMAINING_PURCHASE_HISTORY_REQUIRES_REVIEW",
    };
  }

  if (
    purchaseHistory.hasPreviousCompletedPurchase ||
    purchaseHistory.status === "EXISTING_CUSTOMER"
  ) {
    return {
      ...result,

      status: "EXISTING_CUSTOMER",

      purchaseHistory,

      reviewReason: "OTHER_COMPLETED_PURCHASE_EXISTS",
    };
  }

  if (
    purchaseHistory.status !== "NEW_CUSTOMER" ||
    purchaseHistory.eligibleForWelcomeReward !== true
  ) {
    return {
      ...result,

      purchaseHistory,

      reviewReason: "WELCOME_ELIGIBILITY_NOT_ESTABLISHED",
    };
  }

  return {
    ...result,

    status: "ELIGIBLE_AFTER_REFUND",

    purchaseHistory,

    reviewReason: null,
  };
}
