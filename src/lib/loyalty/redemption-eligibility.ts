import type { Prisma } from "@/generated/prisma/client";

import {
  loadLoyaltyReviewRestrictions,
  isLoyaltyRewardRestricted,
} from "./review-restrictions";

import { evaluateLoyaltyOperation } from "./program-permissions";

import { validateLoyaltyConfig } from "./validate-config";

import {
  hasRestrictedMilestoneHistory,
} from "./milestone-redemption-history";

import { getLoyaltyLocalDate } from "./dates";

import {
  evaluateLoyaltyRedemption,
  type LoyaltyRedemptionPreview,
} from "./reward-redemption";

import {
  loadLoyaltyRedemptionState,
  loadEffectiveRewardRedemption,
  loadAvailableLoyaltyRewards,
} from "./redemption-repository";

import {
  loadLoyaltyCustomerPurchaseHistory,
  type LoyaltyCustomerPurchaseHistory,
} from "./customer-purchase-history";

import type {
  LoyaltyProgramConfig,
  LoyaltyMemberRecord,
  LoyaltyFailureReason,
  LoyaltyResult,
} from "./types";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyRedemptionEligibilityServiceInput = {
  program: LoyaltyProgramConfig;
  member: LoyaltyMemberRecord;

  customerId: number;

  // Optional during checkout preview.
  // Required later when persisting redemption.
  saleId?: number;

  // Optional reward requested by checkout.
  // Must match the oldest eligible reward.
  requestedRewardId?: number;

  eligibleSubtotal: number;
  regularDiscountTotal: number;

  now: Date;
};

export type LoyaltyRedemptionEligibilityServiceResult = {
  preview: LoyaltyRedemptionPreview;

  purchaseHistory: LoyaltyCustomerPurchaseHistory | null;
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

function reject(
  reason: LoyaltyFailureReason,
  message: string,
): LoyaltyResult<LoyaltyRedemptionEligibilityServiceResult> {
  return {
    success: false,
    reason,
    message,
  };
}

// Read-only redemption eligibility evaluation.
//
// The caller must hold the appropriate program
// and membership locks and supply trusted,
// server-calculated purchase amounts.
//
// A successful preview does not reserve or
// consume a reward. Checkout must revalidate
// eligibility before persisting redemption.
export async function loadLoyaltyRedemptionEligibility(
  tx: Prisma.TransactionClient,
  input: LoyaltyRedemptionEligibilityServiceInput,
): Promise<LoyaltyResult<LoyaltyRedemptionEligibilityServiceResult>> {
  const {
    program,
    member,
    customerId,
    saleId,
    requestedRewardId,
    eligibleSubtotal,
    regularDiscountTotal,
    now,
  } = input;

  // Validate trusted transaction input.
  if (
    !isValidId(customerId) ||
    !isValidId(member.id) ||
    member.customerId !== customerId
  ) {
    return reject(
      "CUSTOMER_NOT_ELIGIBLE",
      "La membresía no corresponde al cliente.",
    );
  }

  if (saleId !== undefined && !isValidId(saleId)) {
    throw new Error("LOYALTY_INVALID_SALE_ID");
  }

  if (requestedRewardId !== undefined && !isValidId(requestedRewardId)) {
    return reject("REWARD_NOT_FOUND", "La recompensa no es válida.");
  }

  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_INVALID_REDEMPTION_TIMESTAMP");
  }

  if (!isValidMoney(eligibleSubtotal) || !isValidMoney(regularDiscountTotal)) {
    return reject(
      "INVALID_FINANCIAL_AMOUNT",
      "Los valores de la compra no son válidos.",
    );
  }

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

  if (member.status !== "ACTIVE") {
    return reject("MEMBER_SUSPENDED", "La membresía no está activa.");
  }

  if (regularDiscountTotal > 0) {
    return reject(
      "DISCOUNT_STACKING_NOT_ALLOWED",
      "No se pueden combinar promociones con recompensas.",
    );
  }

  const redemptionDate = getLoyaltyLocalDate(now);

  // Check existing sale and daily redemptions.
  if (saleId !== undefined) {
    const state = await loadLoyaltyRedemptionState(tx, {
      memberId: member.id,
      saleId,
      redemptionDate,
    });

    if (state.alreadyRedeemedSale) {
      return reject(
        "SALE_ALREADY_PROCESSED",
        "Esta venta ya tiene un registro de redención.",
      );
    }

    if (state.alreadyRedeemedRewardForDay) {
      return reject(
        "DAILY_REDEMPTION_LIMIT_REACHED",
        "El cliente ya redimió una recompensa durante este día.",
      );
    }
  } else {
    // Checkout preview may occur before a sale
    // identifier has been generated.
    const dailyRedemptions = await tx.loyaltyRedemption.findMany({
      where: {
        memberId: member.id,
        redemptionDate,
        status: {
          in: ["COMPLETED", "REQUIRES_REVIEW"],
        },
      },
      orderBy: {
        id: "asc",
      },
      take: 2,
    });

    if (dailyRedemptions.length > 1) {
      throw new Error("LOYALTY_INCONSISTENT_DAILY_REDEMPTIONS");
    }

    if (dailyRedemptions.length > 0) {
      return reject(
        "DAILY_REDEMPTION_LIMIT_REACHED",
        "El cliente ya redimió una recompensa durante este día.",
      );
    }
  }

  // Load unresolved administrative restrictions.
  const restrictions = await loadLoyaltyReviewRestrictions(tx, {
    memberId: member.id,
    ...(saleId !== undefined ? { saleId } : {}),
  });

  if (restrictions.blockAllRedemptions) {
    return reject(
      "REQUIRES_OWNER_REVIEW",
      "La redención requiere revisión administrativa.",
    );
  }

  if (
    requestedRewardId !== undefined &&
    isLoyaltyRewardRestricted(
      restrictions,
      requestedRewardId,
    )
  ) {
    return reject(
      "REQUIRES_OWNER_REVIEW",
      "La recompensa seleccionada está en revisión administrativa.",
    );
  }

  // Load reward candidates in oldest-first order.
  const rewards = await loadAvailableLoyaltyRewards(tx, member.id, now);

  if (rewards.length === 0) {
    return reject(
      "REWARD_NOT_AVAILABLE",
      "El cliente no tiene recompensas disponibles.",
    );
  }

  // Only query purchase history if an available
  // welcome reward needs to be evaluated.
  let purchaseHistory: LoyaltyCustomerPurchaseHistory | null = null;

  if (
    rewards.some(
      (reward) =>
        reward.type === "WELCOME" &&
        !isLoyaltyRewardRestricted(
          restrictions,
          reward.id,
        ) &&
        !restrictions.blockWelcomeIssuance,
    )
  ) {
    purchaseHistory = await loadLoyaltyCustomerPurchaseHistory(tx, {
      customerId,
      ...(saleId !== undefined ? { excludeSaleId: saleId } : {}),
    });
  }

  let firstFailure: {
    reason: LoyaltyFailureReason;
    message: string;
  } | null = null;

  for (const reward of rewards) {
    if (
      isLoyaltyRewardRestricted(
        restrictions,
        reward.id,
      ) ||
      (
        reward.type === "WELCOME" &&
        restrictions.blockWelcomeIssuance
      )
    ) {
      firstFailure ??= {
        reason: "REQUIRES_OWNER_REVIEW",
        message:
          "La recompensa requiere revisión administrativa.",
      };

      if (requestedRewardId === reward.id) {
        return reject(
          "REQUIRES_OWNER_REVIEW",
          "La recompensa seleccionada está en revisión administrativa.",
        );
      }

      continue;
    }

    // Fail closed if an AVAILABLE reward already
    // has an effective redemption.
    const effectiveRedemption = await loadEffectiveRewardRedemption(
      tx,
      reward.id,
      member.id,
    );

    if (effectiveRedemption) {
      throw new Error("LOYALTY_AVAILABLE_REWARD_ALREADY_REDEEMED");
    }

    // Ambiguous history must never qualify a
    // customer for a welcome discount.
    if (
      reward.type === "WELCOME" &&
      purchaseHistory?.eligibleForWelcomeReward !== true
    ) {
      firstFailure ??= {
        reason:
          purchaseHistory?.status === "REQUIRES_REVIEW"
            ? "REQUIRES_OWNER_REVIEW"
            : "WELCOME_REWARD_NOT_ELIGIBLE",

        message:
          purchaseHistory?.status === "REQUIRES_REVIEW"
            ? "El historial del cliente requiere revisión."
            : "El descuento de bienvenida solo aplica a clientes nuevos.",
      };

      continue;
    }

    const result = evaluateLoyaltyRedemption({
      program,
      member,
      reward,
      customerId,
      eligibleSubtotal,
      regularDiscountTotal,
      alreadyRedeemedRewardForDay: false,

      hasPreviousCompletedPurchase:
        purchaseHistory?.hasPreviousCompletedPurchase ?? false,

      now,
    });

    if (!result.success) {
      firstFailure ??= {
        reason: result.reason,
        message: result.message,
      };

      continue;
    }

    if (
      await hasRestrictedMilestoneHistory(
        tx,
        reward,
        restrictions.restrictedStampIds,
      )
    ) {
      firstFailure ??= {
        reason: "REQUIRES_OWNER_REVIEW",
        message:
          "El historial de la recompensa requiere revisión administrativa.",
      };

      if (requestedRewardId === reward.id) {
        return reject(
          "REQUIRES_OWNER_REVIEW",
          "El historial de la recompensa requiere revisión administrativa.",
        );
      }

      continue;
    }

    // A customer cannot bypass the oldest
    // eligible reward by choosing a newer one.
    if (requestedRewardId !== undefined && requestedRewardId !== reward.id) {
      return reject(
        "REWARD_NOT_AVAILABLE",
        "Se debe redimir primero la recompensa elegible más antigua.",
      );
    }

    return {
      success: true,
      data: {
        preview: result.data,
        purchaseHistory,
      },
    };
  }

  if (firstFailure) {
    return reject(firstFailure.reason, firstFailure.message);
  }

  return reject(
    "REWARD_NOT_AVAILABLE",
    "No hay recompensas elegibles para esta compra.",
  );
}
