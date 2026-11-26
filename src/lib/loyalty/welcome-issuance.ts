import type { Prisma, LoyaltyReward } from "@/generated/prisma/client";

import { prepareLoyaltyWelcomeReward } from "./reward-issuance";

import {
  loadLifetimeWelcomeReward,
  persistLoyaltyReward,
} from "./reward-repository";

import { appendLoyaltyAudit } from "./audit-repository";

import { loadLoyaltyReviewRestrictions } from "./review-restrictions";

import { evaluateLoyaltyOperation } from "./program-permissions";

import { validateLoyaltyConfig } from "./validate-config";

import type {
  LoyaltyProgramConfig,
  LoyaltyMemberRecord,
  LoyaltyFailureReason,
} from "./types";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyWelcomeIssuanceInput = {
  program: LoyaltyProgramConfig;
  member: LoyaltyMemberRecord;

  // Must be determined from trusted server-side
  // customer and completed purchase history.
  isNewCustomer: boolean;

  now: Date;

  actorUserId?: number | null;
};

export type LoyaltyWelcomeIssuanceResult = {
  memberId: number;

  status: "ISSUED" | "ALREADY_ISSUED" | "SKIPPED";

  reason: LoyaltyFailureReason | null;

  reward: LoyaltyReward | null;
};

function isValidId(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER
  );
}

function isValidDate(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime());
}

// Issue the one-time welcome reward.
//
// Required preconditions:
// - Caller holds the program and membership locks.
// - Customer identity has been verified.
// - Customer history was checked by trusted
//   server-side logic.
// - All enrollment, reward and audit writes
//   participate in the same transaction.
//
// Never trust new-customer eligibility supplied
// directly by a browser or public API client.
export async function issueLoyaltyWelcomeReward(
  tx: Prisma.TransactionClient,
  input: LoyaltyWelcomeIssuanceInput,
): Promise<LoyaltyWelcomeIssuanceResult> {
  const { program, member, isNewCustomer, now, actorUserId } = input;

  if (!isValidId(member.id) || !isValidId(member.customerId)) {
    throw new Error("LOYALTY_INVALID_MEMBER_ID");
  }

  if (!isValidDate(now)) {
    throw new Error("LOYALTY_INVALID_ISSUANCE_TIMESTAMP");
  }

  if (actorUserId != null && !isValidId(actorUserId)) {
    throw new Error("LOYALTY_INVALID_ACTOR_ID");
  }

  if (typeof isNewCustomer !== "boolean") {
    throw new Error("LOYALTY_INVALID_NEW_CUSTOMER_FLAG");
  }

  const result: LoyaltyWelcomeIssuanceResult = {
    memberId: member.id,
    status: "SKIPPED",
    reason: null,
    reward: null,
  };

  // Respect the program launch status.
  const permission = evaluateLoyaltyOperation(
    program.status,
    "ISSUE_WELCOME_REWARD",
  );

  if (!permission.success) {
    result.reason = permission.reason;

    return result;
  }

  if (!validateLoyaltyConfig(program).valid) {
    throw new Error("LOYALTY_INVALID_PROGRAM_CONFIGURATION");
  }

  if (
    !program.launchedAt ||
    !isValidDate(program.launchedAt) ||
    program.launchedAt > now
  ) {
    throw new Error("LOYALTY_INVALID_PROGRAM_LIFECYCLE");
  }

  // A suspended member cannot receive
  // a new welcome reward.
  if (member.status !== "ACTIVE") {
    result.reason = "MEMBER_SUSPENDED";

    return result;
  }

  // Require a valid, verified membership before
  // inspecting its existing welcome reward.
  if (
    typeof member.verifiedPhone !== "string" ||
    !/^\+[1-9]\d{7,14}$/.test(member.verifiedPhone) ||
    member.phoneVerifiedAt === null ||
    !isValidDate(member.phoneVerifiedAt) ||
    member.phoneVerifiedAt > now
  ) {
    result.reason = "PHONE_NOT_VERIFIED";

    return result;
  }

  if (!isValidDate(member.enrolledAt) || member.enrolledAt > now) {
    result.reason = "CUSTOMER_NOT_ELIGIBLE";

    return result;
  }

  if (
    member.termsAcceptedAt === null ||
    !isValidDate(member.termsAcceptedAt) ||
    member.termsAcceptedAt > now ||
    !member.termsVersion?.trim() ||
    member.privacyPolicyAcceptedAt === null ||
    !isValidDate(member.privacyPolicyAcceptedAt) ||
    member.privacyPolicyAcceptedAt > now ||
    !member.privacyPolicyVersion?.trim()
  ) {
    result.reason = "CONSENT_REQUIRED";

    return result;
  }

  // A lifetime welcome reward prevents
  // additional welcome reward issuance,
  // regardless of its current status.
  const existingWelcome = await loadLifetimeWelcomeReward(tx, member.id);

  if (existingWelcome) {
    return {
      ...result,
      status: "ALREADY_ISSUED",
      reason: "WELCOME_REWARD_ALREADY_ISSUED",
      reward: existingWelcome,
    };
  }

  if (!program.welcomeDiscountEnabled) {
    result.reason = "WELCOME_REWARD_NOT_ELIGIBLE";

    return result;
  }

  if (!isNewCustomer) {
    result.reason = "WELCOME_REWARD_NOT_ELIGIBLE";

    return result;
  }

  // Customers enrolled before the official
  // launch cannot automatically receive a
  // new-customer welcome promotion.
  if (member.enrolledAt < program.launchedAt) {
    result.reason = "WELCOME_REWARD_NOT_ELIGIBLE";

    return result;
  }

  // Reuse the approved welcome reward engine.
  const preparation = prepareLoyaltyWelcomeReward({
    program,
    member,
    isNewCustomer,
    alreadyIssuedWelcomeReward: false,
    now,
  });

  if (!preparation.success) {
    if (
      preparation.reason === "INVALID_REWARD_TERMS" ||
      preparation.reason === "PROGRAM_NOT_CONFIGURED"
    ) {
      throw new Error(`LOYALTY_WELCOME_PREPARATION:${preparation.reason}`);
    }

    result.reason = preparation.reason;

    return result;
  }

  const issue = preparation.data;

  // Do not issue a new welcome reward while
  // the member's welcome eligibility remains
  // under administrative review.

  const restrictions = await loadLoyaltyReviewRestrictions(tx, {
    memberId: member.id,
  });

  if (restrictions.blockWelcomeIssuance) {
    result.reason = "REQUIRES_OWNER_REVIEW";

    return result;
  }

  // Persist the original reward terms.
  const persisted = await persistLoyaltyReward(tx, issue);

  if (persisted.duplicate) {
    throw new Error("LOYALTY_UNEXPECTED_WELCOME_DUPLICATE");
  }

  const reward = persisted.record;

  // Welcome rewards must never consume stamps.
  if (reward.type !== "WELCOME" || reward.requiredStamps !== 0) {
    throw new Error("LOYALTY_INVALID_PERSISTED_WELCOME_REWARD");
  }

  // Record the immutable issuance event.
  const audit = await appendLoyaltyAudit(tx, {
    memberId: member.id,

    action: "REWARD_ISSUED",

    actorUserId: actorUserId ?? null,

    entityType: "LoyaltyReward",
    entityId: reward.id,

    description: "Recompensa de bienvenida otorgada a un cliente nuevo.",

    newState: {
      type: "WELCOME",
      status: reward.status,

      discountPercent: reward.discountPercent,

      maximumDiscount: reward.maximumDiscount,

      minimumPurchase: reward.minimumPurchase,

      requiredStamps: 0,

      protectTechnicianCommissions: reward.protectTechnicianCommissions,

      earnedAt: reward.earnedAt.toISOString(),

      issuedAt: reward.issuedAt.toISOString(),

      expiresAt: reward.expiresAt.toISOString(),
    },

    metadata: {
      customerId: member.customerId,

      validityDays: reward.validityDays,

      isNewCustomer: true,
    },

    programVersion: reward.programVersion,

    idempotencyKey: `loyalty-audit:reward-issued:${reward.id}`,
  });

  if (audit.duplicate) {
    throw new Error("LOYALTY_WELCOME_AUDIT_CONFLICT");
  }

  return {
    ...result,
    status: "ISSUED",
    reward,
  };
}
