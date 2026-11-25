import { LOYALTY_ELIGIBLE_ITEM_TYPES } from "./constants";

import type {
  LoyaltyPurchaseItem,
  LoyaltyPurchaseSummary,
  LoyaltyResult,
} from "./types";

const MAX_DATABASE_INTEGER = 2_147_483_647;

const eligibleItemTypes: ReadonlySet<string> = new Set(
  LOYALTY_ELIGIBLE_ITEM_TYPES,
);

export type LoyaltyPurchaseInput = {
  customerId: number;
  items: readonly LoyaltyPurchaseItem[];

  // Discounts already attributed to this customer's
  // eligible services by trusted server-side logic.
  allocatedRegularDiscount: number;
  allocatedLoyaltyDiscount: number;
};

function isValidMoney(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value >= 0 && value <= MAX_DATABASE_INTEGER
  );
}

function isValidCustomerId(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER
  );
}

// Only supported beauty services and add-ons qualify.
export function isLoyaltyEligibleItem(itemType: string): boolean {
  return eligibleItemTypes.has(itemType);
}

// Calculate eligible spending for one specific customer.
// Never attribute another customer's purchases to this member.
export function calculateLoyaltyPurchase(
  input: LoyaltyPurchaseInput,
): LoyaltyResult<LoyaltyPurchaseSummary> {
  if (!isValidCustomerId(input.customerId)) {
    return {
      success: false,
      reason: "CUSTOMER_NOT_ELIGIBLE",
      message: "El cliente no es válido.",
    };
  }

  if (
    !isValidMoney(input.allocatedRegularDiscount) ||
    !isValidMoney(input.allocatedLoyaltyDiscount)
  ) {
    return {
      success: false,
      reason: "INVALID_FINANCIAL_AMOUNT",
      message: "Los descuentos no son válidos.",
    };
  }

  let eligibleSubtotal = 0;
  let excludedSubtotal = 0;

  for (const item of input.items) {
    if (!isValidMoney(item.amount)) {
      return {
        success: false,
        reason: "INVALID_FINANCIAL_AMOUNT",
        message: "El valor de un artículo no es válido.",
      };
    }

    const eligible = isLoyaltyEligibleItem(item.itemType);

    // Unattributed eligible items must not be guessed.
    if (eligible && item.customerId === null && item.amount > 0) {
      return {
        success: false,
        reason: "CUSTOMER_ATTRIBUTION_AMBIGUOUS",
        message: "No se pudo identificar el cliente de un servicio.",
      };
    }

    if (item.customerId !== null && !isValidCustomerId(item.customerId)) {
      return {
        success: false,
        reason: "CUSTOMER_ATTRIBUTION_AMBIGUOUS",
        message: "La asignación del cliente no es válida.",
      };
    }

    // Ignore purchases belonging to other customers.
    if (item.customerId !== input.customerId) {
      continue;
    }

    if (eligible) {
      eligibleSubtotal += item.amount;
    } else {
      excludedSubtotal += item.amount;
    }

    if (!isValidMoney(eligibleSubtotal) || !isValidMoney(excludedSubtotal)) {
      return {
        success: false,
        reason: "INVALID_FINANCIAL_AMOUNT",
        message: "El total de la compra supera el límite permitido.",
      };
    }
  }

  if (eligibleSubtotal === 0) {
    return {
      success: false,
      reason: "NO_ELIGIBLE_ITEMS",
      message: "La compra no contiene servicios elegibles.",
    };
  }

  const totalDiscount =
    input.allocatedRegularDiscount + input.allocatedLoyaltyDiscount;

  if (!isValidMoney(totalDiscount) || totalDiscount > eligibleSubtotal) {
    return {
      success: false,
      reason: "INVALID_FINANCIAL_AMOUNT",
      message: "Los descuentos superan el valor elegible de la compra.",
    };
  }

  const finalEligibleAmount = eligibleSubtotal - totalDiscount;

  return {
    success: true,
    data: {
      customerId: input.customerId,
      eligibleSubtotal,
      excludedSubtotal,
      allocatedRegularDiscount: input.allocatedRegularDiscount,
      allocatedLoyaltyDiscount: input.allocatedLoyaltyDiscount,
      finalEligibleAmount,
    },
  };
}

// Evaluate the financial minimum only.
// Membership, program status and daily limits
// are validated separately by the stamp engine.
export function meetsLoyaltyPurchaseMinimum(
  finalEligibleAmount: number,
  minimumQualifyingPurchase: number,
): boolean {
  if (
    !isValidMoney(finalEligibleAmount) ||
    !isValidMoney(minimumQualifyingPurchase) ||
    minimumQualifyingPurchase === 0
  ) {
    return false;
  }

  return finalEligibleAmount >= minimumQualifyingPurchase;
}
