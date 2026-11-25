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

// Validate immutable reward terms before calculating
// any financial amounts.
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
    terms.protectTechnicianCommissions === true
  );
}

// Calculate a reward discount from its original issued terms.
// Current program settings must not override existing rewards.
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

  // Redemption minimum is evaluated before discounts.
  if (eligibleSubtotal < terms.minimumPurchase) {
    return {
      success: false,
      reason: "MINIMUM_PURCHASE_NOT_MET",
      message:
        "La compra no alcanza el valor mínimo para redimir la recompensa.",
    };
  }

  // Round to whole Colombian pesos.
  // Matches PostgreSQL rounding for positive amounts.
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

  return {
    success: true,
    data: {
      eligibleSubtotal,
      discountPercent: terms.discountPercent,
      maximumDiscount: terms.maximumDiscount,
      minimumPurchase: terms.minimumPurchase,
      discountAmount,
      finalEligibleAmount,

      // TEFF absorbs the entire loyalty discount.
      // The protected amount is commissionable revenue,
      // not an additional commission payment.
      protectedCommissionBaseAmount: discountAmount,
    },
  };
}

export type LoyaltyCheckoutFinancialInput = {
  subtotal: number;
  regularDiscountTotal: number;
  loyaltyDiscountTotal: number;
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

// Calculate sale totals independently from the protected
// technician commission base.
//
// Regular discounts preserve their existing behavior.
// Loyalty discounts are funded entirely by TEFF.
export function calculateLoyaltyCheckoutFinancials(
  input: LoyaltyCheckoutFinancialInput,
): LoyaltyResult<LoyaltyCheckoutFinancialSummary> {
  const { subtotal, regularDiscountTotal, loyaltyDiscountTotal } = input;

  if (
    !isValidMoney(subtotal) ||
    !isValidMoney(regularDiscountTotal) ||
    !isValidMoney(loyaltyDiscountTotal) ||
    subtotal === 0
  ) {
    return {
      success: false,
      reason: "INVALID_FINANCIAL_AMOUNT",
      message: "Los valores financieros de la venta no son válidos.",
    };
  }

  // Only one promotion or reward per checkout.
  if (regularDiscountTotal > 0 && loyaltyDiscountTotal > 0) {
    return {
      success: false,
      reason: "DISCOUNT_STACKING_NOT_ALLOWED",
      message: "No se pueden combinar descuentos con una recompensa TEFF.",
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

  const commissionBaseTotal = subtotal - regularDiscountTotal;

  const protectedCommissionBaseAmount = loyaltyDiscountTotal;

  // Explicit financial reconciliation.
  if (commissionBaseTotal !== finalTotal + protectedCommissionBaseAmount) {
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
