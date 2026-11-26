import type { Prisma } from "@/generated/prisma/client";

import type { LoyaltyProgramConfig } from "./types";

import { validateLoyaltyConfig } from "./validate-config";

import {
  recalculateLoyaltyMemberActivity,
  type LoyaltyMemberActivityResult,
} from "./member-activity";

import {
  expireInactiveLoyaltyStamps,
  type LoyaltyStampExpirationResult,
} from "./stamp-expiration";

export type LoyaltyMemberActivityReconciliationInput = {
  program: LoyaltyProgramConfig;
  memberId: number;
  now: Date;
};

export type LoyaltyMemberActivityReconciliationResult = {
  memberId: number;

  status: "UPDATED" | "UNCHANGED";

  activity: LoyaltyMemberActivityResult;

  expiration: LoyaltyStampExpirationResult;

  activityUpdated: boolean;

  expiredStampIds: number[];
  expiredCount: number;
};

// Reconcile membership activity and stamp inactivity
// following a qualifying visit correction.
//
// Required preconditions:
// - Caller holds the program transaction lock.
// - Caller holds the membership transaction lock.
// - Applicable qualifying visits and stamps have
//   already been reversed in the same transaction.
//
// All activity updates, stamp expirations and audit
// records must commit or roll back together.
//
// This service does not independently create a
// transaction or authorize a financial refund.

export async function reconcileLoyaltyMemberActivity(
  tx: Prisma.TransactionClient,
  input: LoyaltyMemberActivityReconciliationInput,
): Promise<LoyaltyMemberActivityReconciliationResult> {
  const { program, memberId, now } = input;

  if (!validateLoyaltyConfig(program).valid) {
    throw new Error("LOYALTY_INVALID_PROGRAM_CONFIGURATION");
  }

  if (
    !Number.isSafeInteger(memberId) ||
    memberId <= 0 ||
    memberId > 2_147_483_647
  ) {
    throw new Error("LOYALTY_INVALID_ACTIVITY_MEMBER_ID");
  }

  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_INVALID_ACTIVITY_TIMESTAMP");
  }

  // Rebuild membership activity directly from
  // the remaining valid qualifying visits.

  const activity = await recalculateLoyaltyMemberActivity(tx, {
    memberId,
    now,
  });

  if (activity.member.id !== memberId) {
    throw new Error("LOYALTY_RECONCILIATION_MEMBER_MISMATCH");
  }

  // Use the corrected persisted membership,
  // never the original potentially stale record.
  //
  // Expiration must also run when the activity
  // timestamp remains unchanged because the
  // inactivity deadline may now have passed.

  const expiration = await expireInactiveLoyaltyStamps(tx, {
    program,
    member: activity.member,
    now,
  });

  if (expiration.memberId !== memberId) {
    throw new Error("LOYALTY_RECONCILIATION_EXPIRATION_MISMATCH");
  }

  const activityUpdated = activity.activityUpdated;

  const expiredCount = expiration.expiredCount;

  return {
    memberId,

    status: activityUpdated || expiredCount > 0 ? "UPDATED" : "UNCHANGED",

    activity,
    expiration,

    activityUpdated,

    expiredStampIds: [...expiration.expiredStampIds],

    expiredCount,
  };
}
