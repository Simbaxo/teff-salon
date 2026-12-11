import type { Prisma, LoyaltyReward } from "@/generated/prisma/client";

import type { LoyaltyRewardIssue } from "./reward-issuance";

import { validateLoyaltyDiscountTerms } from "./discounts";

import { calculateRewardExpiration, getLoyaltyLocalDate } from "./dates";
import { BIRTHDAY_REWARD_TERMS } from "./birthday-reward-dates";
import { REFERRAL_REWARD_TERMS } from "./referral-code";

import { isValidLoyaltyCommissionPolicy } from "./commission-policy";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyRewardWriteResult = {
  record: LoyaltyReward;
  duplicate: boolean;
};

function isValidId(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER
  );
}

function isValidDate(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime());
}

// Validate a prepared reward before persistence.
//
// The caller must use the approved issuance engine
// to prepare the reward.
export function validatePreparedLoyaltyReward(issue: LoyaltyRewardIssue): void {
  if (!isValidId(issue.memberId)) {
    throw new Error("LOYALTY_INVALID_REWARD_MEMBER_ID");
  }

  if (!isValidId(issue.programVersion)) {
    throw new Error("LOYALTY_INVALID_PROGRAM_VERSION");
  }

  if (
    issue.type !== "WELCOME" &&
    issue.type !== "VISIT_MILESTONE" &&
    issue.type !== "BIRTHDAY" &&
    issue.type !== "REFERRAL"
  ) {
    throw new Error("LOYALTY_INVALID_REWARD_TYPE");
  }

  if (issue.status !== "AVAILABLE") {
    throw new Error("LOYALTY_INVALID_INITIAL_REWARD_STATUS");
  }

  if (!validateLoyaltyDiscountTerms(issue)) {
    throw new Error("LOYALTY_INVALID_REWARD_TERMS");
  }

  // Enforce the commission policy for each reward type.
  if (
    !isValidLoyaltyCommissionPolicy(
      issue.type,
      issue.protectTechnicianCommissions,
    )
  ) {
    throw new Error("LOYALTY_INVALID_REWARD_COMMISSION_POLICY");
  }

  if (
    !Number.isSafeInteger(issue.requiredStamps) ||
    issue.requiredStamps < 0 ||
    issue.requiredStamps > MAX_DATABASE_INTEGER
  ) {
    throw new Error("LOYALTY_INVALID_REQUIRED_STAMPS");
  }

  if (
    !Array.isArray(issue.stampIds) ||
    issue.stampIds.some((stampId) => !isValidId(stampId)) ||
    new Set(issue.stampIds).size !== issue.stampIds.length
  ) {
    throw new Error("LOYALTY_INVALID_REWARD_STAMP_IDS");
  }

  if (
    issue.type === "WELCOME" &&
    (issue.requiredStamps !== 0 || issue.stampIds.length !== 0)
  ) {
    throw new Error("LOYALTY_INVALID_WELCOME_STAMP_REQUIREMENT");
  }

  if (
    issue.type === "BIRTHDAY" &&
    (issue.requiredStamps !== 0 ||
      issue.stampIds.length !== 0 ||
      issue.discountPercent !== BIRTHDAY_REWARD_TERMS.discountPercent ||
      issue.maximumDiscount !== BIRTHDAY_REWARD_TERMS.maximumDiscount ||
      issue.minimumPurchase !== BIRTHDAY_REWARD_TERMS.minimumPurchase ||
      issue.validityDays !== BIRTHDAY_REWARD_TERMS.validityDays)
  ) {
    throw new Error("LOYALTY_INVALID_BIRTHDAY_REWARD_TERMS");
  }

  if (
    issue.type === "REFERRAL" &&
    (!isValidId(issue.referredMemberId) ||
      issue.memberId === issue.referredMemberId ||
      issue.requiredStamps !== 0 ||
      issue.stampIds.length !== 0 ||
      issue.discountPercent !== REFERRAL_REWARD_TERMS.discountPercent ||
      issue.maximumDiscount !== REFERRAL_REWARD_TERMS.maximumDiscount ||
      issue.minimumPurchase !== REFERRAL_REWARD_TERMS.minimumPurchase ||
      issue.validityDays !== REFERRAL_REWARD_TERMS.validityDays)
  ) {
    throw new Error("LOYALTY_INVALID_REFERRAL_REWARD_TERMS");
  }

  if (
    issue.type === "VISIT_MILESTONE" &&
    (issue.requiredStamps === 0 ||
      issue.stampIds.length !== issue.requiredStamps)
  ) {
    throw new Error("LOYALTY_INVALID_MILESTONE_STAMP_REQUIREMENT");
  }

  if (
    !isValidDate(issue.earnedAt) ||
    !isValidDate(issue.issuedAt) ||
    !isValidDate(issue.expiresAt) ||
    issue.earnedAt > issue.issuedAt ||
    issue.expiresAt <= issue.issuedAt
  ) {
    throw new Error("LOYALTY_INVALID_REWARD_TIMESTAMPS");
  }

  if (!isValidId(issue.validityDays)) {
    throw new Error("LOYALTY_INVALID_REWARD_VALIDITY");
  }

  const expectedExpiration = calculateRewardExpiration(
    issue.earnedAt,
    issue.validityDays,
  );

  if (issue.expiresAt.getTime() !== expectedExpiration.getTime()) {
    throw new Error("LOYALTY_INVALID_REWARD_EXPIRATION");
  }

  // Reconstruct the deterministic identifier rather
  // than trusting a caller-supplied arbitrary key.
  let expectedKey: string;
  switch (issue.type) {
    case "WELCOME":
      expectedKey = `loyalty-welcome:${issue.memberId}`;
      break;
    case "BIRTHDAY":
      expectedKey = `loyalty-birthday:${issue.memberId}:${getLoyaltyLocalDate(issue.earnedAt).slice(0, 4)}`;
      break;
    case "REFERRAL":
      expectedKey = `loyalty-referral:${issue.memberId}:${issue.referredMemberId}`;
      break;
    case "VISIT_MILESTONE":
      expectedKey = `loyalty-milestone:${issue.memberId}:${[...issue.stampIds].sort((a, b) => a - b).join("-")}`;
      break;
  }

  if (issue.idempotencyKey !== expectedKey) {
    throw new Error("LOYALTY_INVALID_REWARD_IDEMPOTENCY_KEY");
  }
}

// Compare immutable reward terms.
//
// Mutable lifecycle fields are deliberately excluded:
// an existing reward may already have been redeemed,
// expired or revoked when a request is retried.
export function isSameLoyaltyRewardIssue(
  existing: LoyaltyReward,
  issue: LoyaltyRewardIssue,
): boolean {
  validatePreparedLoyaltyReward(issue);

  return (
    existing.memberId === issue.memberId &&
    existing.type === issue.type &&
    existing.discountPercent === issue.discountPercent &&
    existing.maximumDiscount === issue.maximumDiscount &&
    existing.minimumPurchase === issue.minimumPurchase &&
    existing.protectTechnicianCommissions ===
      issue.protectTechnicianCommissions &&
    existing.programVersion === issue.programVersion &&
    existing.requiredStamps === issue.requiredStamps &&
    existing.earnedAt.getTime() === issue.earnedAt.getTime() &&
    existing.issuedAt.getTime() === issue.issuedAt.getTime() &&
    existing.expiresAt.getTime() === issue.expiresAt.getTime() &&
    existing.validityDays === issue.validityDays &&
    existing.idempotencyKey === issue.idempotencyKey
  );
}

// Load any lifetime welcome reward.
//
// All statuses are included. An expired, redeemed
// or revoked welcome reward still prevents another
// automatic welcome reward from being issued.
export async function loadLifetimeWelcomeReward(
  tx: Prisma.TransactionClient,
  memberId: number,
): Promise<LoyaltyReward | null> {
  if (!isValidId(memberId)) {
    throw new Error("LOYALTY_INVALID_REWARD_MEMBER_ID");
  }

  const rewards = await tx.loyaltyReward.findMany({
    where: {
      memberId,
      type: "WELCOME",
    },

    orderBy: {
      id: "asc",
    },

    take: 2,
  });

  if (rewards.length > 1) {
    throw new Error("LOYALTY_DUPLICATE_WELCOME_REWARDS");
  }

  const reward = rewards[0] ?? null;

  if (reward && (reward.memberId !== memberId || reward.type !== "WELCOME")) {
    throw new Error("LOYALTY_INCONSISTENT_WELCOME_REWARD");
  }

  return reward;
}

// Persist an already prepared reward.
//
// IMPORTANT:
// - The caller must hold program and membership locks.
// - Milestone rewards must consume their selected
//   stamps in the same surrounding transaction.
// - Audit records must be created in that transaction.
// - Never commit a milestone reward independently
//   from its stamp consumption.
//
// This repository does not open a transaction.
export async function persistLoyaltyReward(
  tx: Prisma.TransactionClient,
  issue: LoyaltyRewardIssue,
): Promise<LoyaltyRewardWriteResult> {
  validatePreparedLoyaltyReward(issue);

  const existing = await tx.loyaltyReward.findUnique({
    where: {
      idempotencyKey: issue.idempotencyKey,
    },
  });

  if (existing) {
    if (!isSameLoyaltyRewardIssue(existing, issue)) {
      throw new Error("LOYALTY_REWARD_IDEMPOTENCY_CONFLICT");
    }

    return {
      record: existing,
      duplicate: true,
    };
  }

  if (issue.type === "WELCOME") {
    const existingWelcome = await loadLifetimeWelcomeReward(tx, issue.memberId);

    if (existingWelcome) {
      throw new Error("LOYALTY_WELCOME_REWARD_ALREADY_ISSUED");
    }
  }

  const record = await tx.loyaltyReward.create({
    data: {
      memberId: issue.memberId,

      type: issue.type,
      status: "AVAILABLE",

      discountPercent: issue.discountPercent,

      maximumDiscount: issue.maximumDiscount,

      minimumPurchase: issue.minimumPurchase,

      protectTechnicianCommissions: issue.protectTechnicianCommissions,

      programVersion: issue.programVersion,

      requiredStamps: issue.requiredStamps,

      earnedAt: issue.earnedAt,
      issuedAt: issue.issuedAt,
      expiresAt: issue.expiresAt,

      validityDays: issue.validityDays,

      idempotencyKey: issue.idempotencyKey,
    },
  });

  return {
    record,
    duplicate: false,
  };
}
