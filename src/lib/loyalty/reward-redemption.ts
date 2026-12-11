import { evaluateLoyaltyOperation } from "./program-permissions";

import {
  calculateLoyaltyDiscount,
  validateLoyaltyDiscountTerms,
} from "./discounts";

import { isLoyaltyExpired, getLoyaltyLocalDate } from "./dates";

import { validateLoyaltyConfig } from "./validate-config";

import { isValidLoyaltyCommissionPolicy } from "./commission-policy";

import type {
  LoyaltyRedemptionEligibilityInput,
  LoyaltyDiscountCalculation,
  LoyaltyRewardRecord,
  LoyaltyFailureReason,
  LoyaltyResult,
} from "./types";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyRedemptionInput = LoyaltyRedemptionEligibilityInput & {
  // Must be calculated from trusted customer history.
  hasPreviousCompletedPurchase: boolean;
};

export type LoyaltyRedemptionPreview = LoyaltyDiscountCalculation & {
  memberId: number;
  customerId: number;
  rewardId: number;
  rewardType: LoyaltyRewardRecord["type"];
  rewardExpiresAt: Date;
  redemptionDate: string;
  programVersion: number;
  rewardProgramVersion: number;
};

function reject(
  reason: LoyaltyFailureReason,
  message: string,
): LoyaltyResult<LoyaltyRedemptionPreview> {
  return {
    success: false,
    reason,
    message,
  };
}

function isValidDate(value: Date | null): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}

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

// Evaluate a reward without consuming it.
// The caller must provide trusted server-side data.
export function evaluateLoyaltyRedemption(
  input: LoyaltyRedemptionInput,
): LoyaltyResult<LoyaltyRedemptionPreview> {
  const {
    program,
    member,
    reward,
    customerId,
    eligibleSubtotal,
    regularDiscountTotal,
    alreadyRedeemedRewardForDay,
    hasPreviousCompletedPurchase,
    now,
  } = input;

  const permission = evaluateLoyaltyOperation(program.status, "REDEEM_REWARD");

  if (!permission.success) {
    return permission;
  }

  if (!validateLoyaltyConfig(program).valid) {
    return reject(
      "PROGRAM_NOT_CONFIGURED",
      "La configuración del programa no es válida.",
    );
  }

  if (!isValidDate(now)) {
    return reject(
      "INVALID_REWARD_TERMS",
      "La fecha de redención no es válida.",
    );
  }

  // Validate the customer and membership.
  if (
    !isValidId(customerId) ||
    !isValidId(member.id) ||
    member.customerId !== customerId ||
    !isValidDate(member.enrolledAt) ||
    member.enrolledAt > now
  ) {
    return reject(
      "CUSTOMER_NOT_ELIGIBLE",
      "La membresía no corresponde al cliente.",
    );
  }

  if (member.status !== "ACTIVE") {
    return reject("MEMBER_SUSPENDED", "La membresía no está activa.");
  }

  // Require verified phone ownership.
  if (
    typeof member.verifiedPhone !== "string" ||
    !/^\+[1-9]\d{7,14}$/.test(member.verifiedPhone) ||
    !isValidDate(member.phoneVerifiedAt) ||
    member.phoneVerifiedAt > now
  ) {
    return reject(
      "PHONE_NOT_VERIFIED",
      "El número de celular debe estar verificado.",
    );
  }

  // Required consent is separate from marketing consent.
  if (
    !isValidDate(member.termsAcceptedAt) ||
    member.termsAcceptedAt > now ||
    !member.termsVersion?.trim() ||
    !isValidDate(member.privacyPolicyAcceptedAt) ||
    member.privacyPolicyAcceptedAt > now ||
    !member.privacyPolicyVersion?.trim()
  ) {
    return reject(
      "CONSENT_REQUIRED",
      "El cliente debe aceptar los términos y la política de privacidad.",
    );
  }

  // Validate reward identity and ownership.
  if (!isValidId(reward.id)) {
    return reject("REWARD_NOT_FOUND", "La recompensa no es válida.");
  }

  if (reward.memberId !== member.id) {
    return reject(
      "REWARD_OWNERSHIP_MISMATCH",
      "La recompensa no pertenece al cliente.",
    );
  }

  if (!["WELCOME", "VISIT_MILESTONE", "BIRTHDAY", "REFERRAL", "MANUAL"].includes(reward.type)) {
    return reject(
      "INVALID_REWARD_TERMS",
      "El tipo de recompensa no es válido.",
    );
  }

  if (reward.status === "EXPIRED") {
    return reject("REWARD_EXPIRED", "La recompensa ha vencido.");
  }

  if (reward.status !== "AVAILABLE") {
    return reject("REWARD_NOT_AVAILABLE", "La recompensa no está disponible.");
  }

  // Validate the reward lifecycle.
  if (
    !isValidDate(reward.earnedAt) ||
    !isValidDate(reward.issuedAt) ||
    !isValidDate(reward.expiresAt) ||
    reward.earnedAt > reward.issuedAt ||
    reward.issuedAt > now ||
    reward.expiresAt <= reward.earnedAt ||
    reward.redeemedAt !== null ||
    reward.expiredAt !== null ||
    reward.revokedAt !== null
  ) {
    return reject(
      "INVALID_REWARD_TERMS",
      "La información de la recompensa es inconsistente.",
    );
  }

  if (isLoyaltyExpired(reward.expiresAt, now)) {
    return reject("REWARD_EXPIRED", "La recompensa ha vencido.");
  }

  // Welcome rewards are exclusive to the first purchase.
  if (reward.type === "WELCOME" && hasPreviousCompletedPurchase !== false) {
    return reject(
      "WELCOME_REWARD_NOT_ELIGIBLE",
      "El descuento de bienvenida solo aplica en la primera compra.",
    );
  }

  // Validate financial values before calculating discounts.
  if (!isValidMoney(eligibleSubtotal) || !isValidMoney(regularDiscountTotal)) {
    return reject(
      "INVALID_FINANCIAL_AMOUNT",
      "Los valores de la compra no son válidos.",
    );
  }

  if (regularDiscountTotal > 0) {
    return reject(
      "DISCOUNT_STACKING_NOT_ALLOWED",
      "No se pueden combinar promociones con recompensas.",
    );
  }

  if (alreadyRedeemedRewardForDay) {
    return reject(
      "DAILY_REDEMPTION_LIMIT_REACHED",
      "El cliente ya redimió una recompensa durante este día.",
    );
  }

  // Use immutable reward terms, not current program defaults.
  if (
    !validateLoyaltyDiscountTerms(reward) ||
    !isValidId(reward.programVersion) ||
    !isValidLoyaltyCommissionPolicy(
      reward.type,
      reward.protectTechnicianCommissions,
    )
  ) {
    return reject(
      "INVALID_REWARD_TERMS",
      "Las condiciones de la recompensa no son válidas.",
    );
  }

  const calculation = calculateLoyaltyDiscount(eligibleSubtotal, reward);

  if (!calculation.success) {
    return calculation;
  }

  return {
    success: true,
    data: {
      ...calculation.data,
      memberId: member.id,
      customerId,
      rewardId: reward.id,
      rewardType: reward.type,
      rewardExpiresAt: new Date(reward.expiresAt),
      redemptionDate: getLoyaltyLocalDate(now),
      programVersion: program.version,
      rewardProgramVersion: reward.programVersion,
    },
  };
}

export type LoyaltyRewardSelectionInput = Omit<
  LoyaltyRedemptionInput,
  "reward"
> & {
  rewards: readonly LoyaltyRewardRecord[];
};

// Select the oldest valid reward that is eligible
// for the current purchase.
//
// Do not mutate the original reward collection.
export function selectOldestEligibleReward(
  input: LoyaltyRewardSelectionInput,
): LoyaltyRedemptionPreview | null {
  const { rewards, ...context } = input;

  const eligibleRewards: {
    reward: LoyaltyRewardRecord;
    preview: LoyaltyRedemptionPreview;
  }[] = [];

  for (const reward of rewards) {
    const result = evaluateLoyaltyRedemption({
      ...context,
      reward,
    });

    if (result.success) {
      eligibleRewards.push({
        reward,
        preview: result.data,
      });
    }
  }

  eligibleRewards.sort(
    (first, second) =>
      first.reward.earnedAt.getTime() - second.reward.earnedAt.getTime() ||
      first.reward.id - second.reward.id,
  );

  return eligibleRewards[0]?.preview ?? null;
}
