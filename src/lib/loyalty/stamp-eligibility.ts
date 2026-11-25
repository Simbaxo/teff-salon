import { evaluateLoyaltyOperation } from "./program-permissions";

import { meetsLoyaltyPurchaseMinimum } from "./purchase-eligibility";

import { isValidLoyaltyCalendarDate } from "./dates";

import { validateLoyaltyConfig } from "./validate-config";

import type {
  LoyaltyStampEligibilityInput,
  LoyaltyFailureReason,
  LoyaltyResult,
} from "./types";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyStampAward = {
  memberId: number;
  customerId: number;
  saleId: number;
  visitDate: string;
  qualifyingAmount: number;
  minimumQualifyingPurchase: number;
  programVersion: number;
  source: "CHECKOUT";
  idempotencyKey: string;
};

function reject(
  reason: LoyaltyFailureReason,
  message: string,
): LoyaltyResult<LoyaltyStampAward> {
  return {
    success: false,
    reason,
    message,
  };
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

function isValidTimestamp(value: Date | null): boolean {
  return value instanceof Date && Number.isFinite(value.getTime());
}

function hasAcceptedVersion(value: string | null): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

// Evaluate stamp eligibility without modifying the database.
// The caller must provide trusted server-side financial data.
export function evaluateLoyaltyStampEligibility(
  input: LoyaltyStampEligibilityInput,
): LoyaltyResult<LoyaltyStampAward> {
  const {
    program,
    member,
    customerId,
    saleId,
    visitDate,
    saleCompleted,
    purchase,
    alreadyEarnedStampForDay,
    usedLoyaltyReward,
  } = input;

  // Program must permit automatic stamp accumulation.
  const permission = evaluateLoyaltyOperation(program.status, "EARN_STAMP");

  if (!permission.success) {
    return permission;
  }

  // Fail closed if the stored configuration is invalid.
  if (!validateLoyaltyConfig(program).valid) {
    return reject(
      "PROGRAM_NOT_CONFIGURED",
      "La configuración de TEFF Rewards no es válida.",
    );
  }

  // Verify customer and membership identity.
  if (
    !isValidId(customerId) ||
    !isValidId(member.id) ||
    member.customerId !== customerId ||
    purchase.customerId !== customerId
  ) {
    return reject(
      "CUSTOMER_NOT_ELIGIBLE",
      "La membresía no corresponde al cliente de la venta.",
    );
  }

  if (member.status !== "ACTIVE") {
    return reject("MEMBER_SUSPENDED", "La membresía no está activa.");
  }

  // Anonymous or unverified customers cannot earn stamps.
  if (
    typeof member.verifiedPhone !== "string" ||
    !/^\+[1-9]\d{7,14}$/.test(member.verifiedPhone) ||
    !isValidTimestamp(member.phoneVerifiedAt)
  ) {
    return reject(
      "PHONE_NOT_VERIFIED",
      "El número de celular debe estar verificado.",
    );
  }

  // Membership acceptance is required.
  // WhatsApp marketing consent remains optional.
  if (
    !isValidTimestamp(member.termsAcceptedAt) ||
    !hasAcceptedVersion(member.termsVersion) ||
    !isValidTimestamp(member.privacyPolicyAcceptedAt) ||
    !hasAcceptedVersion(member.privacyPolicyVersion)
  ) {
    return reject(
      "CONSENT_REQUIRED",
      "El cliente debe aceptar los términos y la política de privacidad.",
    );
  }

  // Only finalized sales can generate automatic stamps.
  if (saleCompleted !== true || !isValidId(saleId)) {
    return reject("SALE_NOT_COMPLETED", "La venta debe estar finalizada.");
  }

  if (!isValidLoyaltyCalendarDate(visitDate)) {
    return reject(
      "CUSTOMER_NOT_ELIGIBLE",
      "La fecha de la visita no es válida.",
    );
  }

  // Validate the purchase financial snapshot.
  const {
    eligibleSubtotal,
    excludedSubtotal,
    allocatedRegularDiscount,
    allocatedLoyaltyDiscount,
    finalEligibleAmount,
  } = purchase;

  if (
    !isValidMoney(eligibleSubtotal) ||
    !isValidMoney(excludedSubtotal) ||
    !isValidMoney(allocatedRegularDiscount) ||
    !isValidMoney(allocatedLoyaltyDiscount) ||
    !isValidMoney(finalEligibleAmount) ||
    finalEligibleAmount !==
      eligibleSubtotal - allocatedRegularDiscount - allocatedLoyaltyDiscount
  ) {
    return reject(
      "INVALID_FINANCIAL_AMOUNT",
      "Los valores de la compra no se pudieron conciliar.",
    );
  }

  if (eligibleSubtotal === 0) {
    return reject(
      "NO_ELIGIBLE_ITEMS",
      "La compra no contiene servicios elegibles.",
    );
  }

  // Prevent combining ordinary and loyalty discounts.
  if (allocatedRegularDiscount > 0 && allocatedLoyaltyDiscount > 0) {
    return reject(
      "DISCOUNT_STACKING_NOT_ALLOWED",
      "No se pueden combinar descuentos.",
    );
  }

  // The redemption flag must match the customer's
  // recorded loyalty discount.
  if (usedLoyaltyReward !== allocatedLoyaltyDiscount > 0) {
    return reject(
      "INVALID_FINANCIAL_AMOUNT",
      "La información de la recompensa no coincide con la venta.",
    );
  }

  // Check actual eligible spending after all discounts.
  if (
    !meetsLoyaltyPurchaseMinimum(
      finalEligibleAmount,
      program.minimumQualifyingPurchase,
    )
  ) {
    return reject(
      "MINIMUM_PURCHASE_NOT_MET",
      "La compra no alcanza el mínimo para acumular un sello.",
    );
  }

  // One stamp per customer per Colombia calendar day.
  if (alreadyEarnedStampForDay) {
    return reject(
      "DAILY_STAMP_LIMIT_REACHED",
      "El cliente ya acumuló un sello durante esta fecha.",
    );
  }

  // Return the validated data required to create a stamp.
  // The database transaction will enforce uniqueness.
  return {
    success: true,
    data: {
      memberId: member.id,
      customerId,
      saleId,
      visitDate,
      qualifyingAmount: finalEligibleAmount,
      minimumQualifyingPurchase: program.minimumQualifyingPurchase,
      programVersion: program.version,
      source: "CHECKOUT",
      idempotencyKey: `loyalty-stamp:checkout:${member.id}:${saleId}`,
    },
  };
}
