import type {
  LoyaltyDiscountTerms,
  LoyaltyDiscountCalculation,
  LoyaltyResult,
} from "./types";

const MAX_DATABASE_INTEGER = 2_147_483_647;

function isValidMoney(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value >= 0 && value <= MAX_DATABASE_INTEGER
  );
}

// Both protected and unprotected loyalty discounts
// are supported.
//
// Reward-specific commission policies are validated
// separately during issuance and redemption.
export function validateLoyaltyDiscountTerms(
  terms: LoyaltyDiscountTerms,
): boolean {
  return (
    Number.isSafeInteger(terms.discountPercent) &&
    terms.discountPercent >= 1 &&
    terms.discountPercent <= 100 &&
    isValidMoney(terms.maximumDiscount) &&
    terms.maximumDiscount > 0 &&
    isValidMoney(terms.minimumPurchase) &&
    terms.minimumPurchase > 0 &&
    typeof terms.protectTechnicianCommissions === "boolean"
  );
}

// Calculate discounts using the original issued terms.
//
// Welcome rewards reduce commissionable revenue.
// Milestone rewards preserve commissionable revenue.
export function calculateLoyaltyDiscount(
  eligibleSubtotal: number,
  terms: LoyaltyDiscountTerms,
): LoyaltyResult<LoyaltyDiscountCalculation> {
  if (!isValidMoney(eligibleSubtotal)) {
    return {
      success: false,
      reason: "INVALID_FINANCIAL_AMOUNT",
      message: "El valor de la compra no es válido.",
    };
  }

  if (!validateLoyaltyDiscountTerms(terms)) {
    return {
      success: false,
      reason: "INVALID_REWARD_TERMS",
      message: "Las condiciones de la recompensa no son válidas.",
    };
  }

  if (eligibleSubtotal < terms.minimumPurchase) {
    return {
      success: false,
      reason: "MINIMUM_PURCHASE_NOT_MET",
      message:
        "La compra no alcanza el valor mínimo para redimir la recompensa.",
    };
  }

  // Round to whole Colombian pesos.
  const percentageDiscount = Math.floor(
    (eligibleSubtotal * terms.discountPercent + 50) / 100,
  );

  const discountAmount = Math.min(
    percentageDiscount,
    terms.maximumDiscount,
    eligibleSubtotal,
  );

  if (discountAmount <= 0) {
    return {
      success: false,
      reason: "INVALID_FINANCIAL_AMOUNT",
      message: "El descuento calculado no es válido.",
    };
  }

  const finalEligibleAmount = eligibleSubtotal - discountAmount;

  // Only protected rewards restore the discounted
  // amount to the technician commission base.
  const protectedCommissionBaseAmount = terms.protectTechnicianCommissions
    ? discountAmount
    : 0;

  return {
    success: true,
    data: {
      eligibleSubtotal,

      discountPercent: terms.discountPercent,

      maximumDiscount: terms.maximumDiscount,

      minimumPurchase: terms.minimumPurchase,

      discountAmount,
      finalEligibleAmount,
      protectedCommissionBaseAmount,
    },
  };
}

export type LoyaltyCheckoutFinancialInput = {
  subtotal: number;
  regularDiscountTotal: number;
  loyaltyDiscountTotal: number;

  // Must come from the validated reward calculation.
  //
  // Welcome reward: 0.
  // Protected milestone reward: full loyalty discount.
  protectedCommissionBaseAmount: number;
};

export type LoyaltyCheckoutFinancialSummary = {
  subtotal: number;
  regularDiscountTotal: number;
  loyaltyDiscountTotal: number;
  discountTotal: number;
  finalTotal: number;
  commissionBaseTotal: number;
  protectedCommissionBaseAmount: number;
};

// Reconcile actual customer revenue and commissionable
// production without treating every loyalty discount
// as a salon-funded discount.
export function calculateLoyaltyCheckoutFinancials(
  input: LoyaltyCheckoutFinancialInput,
): LoyaltyResult<LoyaltyCheckoutFinancialSummary> {
  const {
    subtotal,
    regularDiscountTotal,
    loyaltyDiscountTotal,
    protectedCommissionBaseAmount,
  } = input;

  if (
    !isValidMoney(subtotal) ||
    !isValidMoney(regularDiscountTotal) ||
    !isValidMoney(loyaltyDiscountTotal) ||
    !isValidMoney(protectedCommissionBaseAmount) ||
    subtotal === 0
  ) {
    return {
      success: false,
      reason: "INVALID_FINANCIAL_AMOUNT",
      message: "Los valores financieros de la venta no son válidos.",
    };
  }

  // One promotion or loyalty reward per checkout.
  if (regularDiscountTotal > 0 && loyaltyDiscountTotal > 0) {
    return {
      success: false,
      reason: "DISCOUNT_STACKING_NOT_ALLOWED",
      message: "No se pueden combinar descuentos con una recompensa TEFF.",
    };
  }

  // Commission protection cannot exceed
  // the actual loyalty discount.
  if (protectedCommissionBaseAmount > loyaltyDiscountTotal) {
    return {
      success: false,
      reason: "INVALID_FINANCIAL_AMOUNT",
      message:
        "La base de comisión protegida supera el descuento de fidelidad.",
    };
  }

  // Phase 1 supports either fully protected
  // or completely unprotected loyalty discounts.
  if (
    protectedCommissionBaseAmount !== 0 &&
    protectedCommissionBaseAmount !== loyaltyDiscountTotal
  ) {
    return {
      success: false,
      reason: "INVALID_FINANCIAL_AMOUNT",
      message:
        "La protección de comisiones no corresponde a una modalidad válida.",
    };
  }

  const discountTotal = regularDiscountTotal + loyaltyDiscountTotal;

  if (!isValidMoney(discountTotal) || discountTotal >= subtotal) {
    return {
      success: false,
      reason: "INVALID_FINANCIAL_AMOUNT",
      message: "El total final de la venta debe ser mayor que cero.",
    };
  }

  const finalTotal = subtotal - discountTotal;

  // Restore only the protected portion of
  // the loyalty discount to commissionable revenue.
  const commissionBaseTotal = finalTotal + protectedCommissionBaseAmount;

  if (!isValidMoney(commissionBaseTotal) || commissionBaseTotal > subtotal) {
    return {
      success: false,
      reason: "INVALID_FINANCIAL_AMOUNT",
      message: "No se pudieron conciliar las comisiones de la venta.",
    };
  }

  return {
    success: true,
    data: {
      subtotal,
      regularDiscountTotal,
      loyaltyDiscountTotal,
      discountTotal,
      finalTotal,
      commissionBaseTotal,
      protectedCommissionBaseAmount,
    },
  };
}
