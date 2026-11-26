import type {
  Prisma,
  LoyaltyStamp,
  LoyaltyReward,
  LoyaltyRedemption,
  LoyaltyQualifyingVisit,
} from "@/generated/prisma/client";

import { loadLoyaltyQualifyingVisit } from "./qualifying-visit-repository";

import { loadLoyaltyRewardForRedemption } from "./redemption-repository";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyReversalLookupInput = {
  memberId: number;
  saleId: number;
};

export type LoyaltyReversalLookupState = {
  memberId: number;
  saleId: number;

  qualifyingVisit: LoyaltyQualifyingVisit | null;

  stamp: LoyaltyStamp | null;
  stampReward: LoyaltyReward | null;

  redemption: LoyaltyRedemption | null;
  redeemedReward: LoyaltyReward | null;

  hasLoyaltyActivity: boolean;
};

function isValidId(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER
  );
}

// Load the original loyalty activity associated
// with a corrected or refunded sale.
//
// Required preconditions:
// - Caller holds program and membership locks.
// - Sale correction has been authorized.
// - Customer attribution has been verified.
//
// All lifecycle statuses are included to prevent
// duplicate reversals and accidental restoration.
//
// This repository performs no write operations.
export async function loadLoyaltyReversalState(
  tx: Prisma.TransactionClient,
  input: LoyaltyReversalLookupInput,
): Promise<LoyaltyReversalLookupState> {
  const { memberId, saleId } = input;

  if (!isValidId(memberId)) {
    throw new Error("LOYALTY_INVALID_MEMBER_ID");
  }

  if (!isValidId(saleId)) {
    throw new Error("LOYALTY_INVALID_SALE_ID");
  }

  // Load the original qualifying visit,
  // including previously reversed activity.
  const qualifyingVisit = await loadLoyaltyQualifyingVisit(
    tx,
    memberId,
    saleId,
  );

  // Load the stamp originally generated
  // by this member and sale.
  const stamp = await tx.loyaltyStamp.findUnique({
    where: {
      memberId_saleId: {
        memberId,
        saleId,
      },
    },
  });

  if (stamp && (stamp.memberId !== memberId || stamp.saleId !== saleId)) {
    throw new Error("LOYALTY_REVERSAL_STAMP_IDENTITY_MISMATCH");
  }

  // A qualifying visit that originally awarded
  // a stamp must retain its stamp history.
  if (qualifyingVisit?.stampAwarded === true && !stamp) {
    throw new Error("LOYALTY_REVERSAL_MISSING_STAMP_HISTORY");
  }

  // Automatically issued stamps must have a
  // corresponding qualifying visit ledger entry.
  if (
    stamp &&
    (stamp.source === "CHECKOUT" || stamp.source === "HISTORICAL_IMPORT") &&
    !qualifyingVisit
  ) {
    throw new Error("LOYALTY_REVERSAL_MISSING_QUALIFYING_VISIT");
  }

  if (
    stamp &&
    qualifyingVisit &&
    (stamp.source === "CHECKOUT" || stamp.source === "HISTORICAL_IMPORT")
  ) {
    if (
      !qualifyingVisit.stampAwarded ||
      stamp.source !== qualifyingVisit.source ||
      stamp.visitDate !== qualifyingVisit.visitDate ||
      stamp.qualifyingAmount !== qualifyingVisit.qualifyingAmount ||
      stamp.minimumQualifyingPurchase !==
        qualifyingVisit.minimumQualifyingPurchase ||
      stamp.programVersion !== qualifyingVisit.programVersion ||
      stamp.earnedAt.getTime() !== qualifyingVisit.visitedAt.getTime()
    ) {
      throw new Error("LOYALTY_REVERSAL_QUALIFICATION_MISMATCH");
    }

    // Automatically issued stamps and their
    // qualifying visits must be reversed together.
    if (
      (stamp.status === "REVERSED") !==
      (qualifyingVisit.status === "REVERSED")
    ) {
      throw new Error("LOYALTY_REVERSAL_INCONSISTENT_ACTIVITY");
    }
  }

  // Load the reward originally generated
  // by this stamp, if one exists.
  let stampReward: LoyaltyReward | null = null;

  if (stamp && stamp.rewardId !== null) {
    stampReward = await loadLoyaltyRewardForRedemption(
      tx,
      stamp.rewardId,
      memberId,
    );

    if (!stampReward) {
      throw new Error("LOYALTY_REVERSAL_EARNED_REWARD_NOT_FOUND");
    }

    if (
      stampReward.id !== stamp.rewardId ||
      stampReward.memberId !== memberId
    ) {
      throw new Error("LOYALTY_REVERSAL_EARNED_REWARD_MISMATCH");
    }

    if (stampReward.type !== "VISIT_MILESTONE") {
      throw new Error("LOYALTY_REVERSAL_INVALID_EARNED_REWARD_TYPE");
    }
  }

  // A consumed stamp must retain its reward link.
  if (stamp?.status === "CONSUMED" && !stampReward) {
    throw new Error("LOYALTY_REVERSAL_MISSING_EARNED_REWARD");
  }

  // A sale can have only one redemption.
  // Include reversed and review-required records.
  const saleRedemption = await tx.loyaltyRedemption.findUnique({
    where: {
      saleId,
    },
  });

  // Shared checkouts may contain activity belonging
  // to several customers. Only load a redemption
  // for the membership currently being corrected.
  const redemption =
    saleRedemption?.memberId === memberId ? saleRedemption : null;

  let redeemedReward: LoyaltyReward | null = null;

  if (redemption) {
    redeemedReward = await loadLoyaltyRewardForRedemption(
      tx,
      redemption.rewardId,
      memberId,
    );

    if (!redeemedReward) {
      throw new Error("LOYALTY_REVERSAL_REDEEMED_REWARD_NOT_FOUND");
    }

    if (
      redeemedReward.id !== redemption.rewardId ||
      redeemedReward.memberId !== memberId
    ) {
      throw new Error("LOYALTY_REVERSAL_REDEEMED_REWARD_MISMATCH");
    }
  }

  return {
    memberId,
    saleId,

    qualifyingVisit,

    stamp,
    stampReward,

    redemption,
    redeemedReward,

    hasLoyaltyActivity:
      qualifyingVisit !== null || stamp !== null || redemption !== null,
  };
}
