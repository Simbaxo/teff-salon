import type { Prisma } from "@/generated/prisma/client";

import { loadLoyaltyProgram } from "@/lib/loyalty/program-repository";

import { loadLoyaltyMemberByCustomerId } from "@/lib/loyalty/member-repository";
import { lockPendingReferralForCheckout, type PendingLoyaltyReferral } from "@/lib/loyalty/referral-issuance";

import { loadLoyaltyRedemptionEligibility } from "@/lib/loyalty/redemption-eligibility";

import {
  calculateLoyaltyCheckoutFinancials,
  type LoyaltyCheckoutFinancialSummary,
} from "@/lib/loyalty/discounts";

import { calculateLoyaltyPurchase } from "@/lib/loyalty/purchase-eligibility";

import { canPerformLoyaltyOperation } from "@/lib/loyalty/program-permissions";

import type {
  LoyaltyProgramConfig,
  LoyaltyMemberRecord,
  LoyaltyPurchaseSummary,
} from "@/lib/loyalty/types";

const MAX_DATABASE_INTEGER = 2_147_483_647;

type CheckoutCustomerReference = {
  customerId: number;
};

export type PrepareLoyaltyCheckoutInput = {
  appointments: readonly CheckoutCustomerReference[];

  subtotal: number;

  regularDiscountTotal: number;

  requestedRewardId: number | null;

  now: Date;
};

export type PreparedLoyaltyCheckout = {
  program: LoyaltyProgramConfig;
  member: LoyaltyMemberRecord;

  customerId: number;

  requestedRewardId: number | null;

  purchase: LoyaltyPurchaseSummary;

  financials: LoyaltyCheckoutFinancialSummary;
  pendingReferral?: PendingLoyaltyReferral | null;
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

export class LoyaltyCheckoutRejected extends Error {
  constructor(
    public readonly reason: string,
    message: string,
  ) {
    super(message);

    this.name = "LoyaltyCheckoutRejected";
  }
}

// Resolve the customer exclusively from validated
// appointment records.
//
// Multiple technicians are supported.
// Multiple customers are not supported in Phase 1.

export function resolveLoyaltyCheckoutCustomer(
  appointments: readonly CheckoutCustomerReference[],
): number | null {
  if (appointments.length === 0) {
    return null;
  }

  const customerIds = appointments.map((appointment) => appointment.customerId);

  if (customerIds.some((id) => !isValidId(id))) {
    return null;
  }

  const uniqueCustomerIds = new Set(customerIds);

  if (uniqueCustomerIds.size !== 1) {
    return null;
  }

  return customerIds[0];
}

// Validate the requested reward identifier.
//
// Never accept a customer-provided discount,
// commission protection amount or membership ID.

export function parseCheckoutLoyaltyRewardId(value: unknown): number | null {
  if (value === undefined || value === null) {
    return null;
  }

  if (typeof value !== "number" || !isValidId(value)) {
    throw new LoyaltyCheckoutRejected(
      "INVALID_REWARD_ID",
      "La recompensa seleccionada no es válida.",
    );
  }

  return value;
}

// Prepare loyalty activity inside the existing
// protected checkout transaction.
//
// This service does not create a sale, consume
// rewards or award stamps.
//
// The caller must already have validated all
// appointment and checkout line-item information.

export async function prepareLoyaltyCheckout(
  tx: Prisma.TransactionClient,
  input: PrepareLoyaltyCheckoutInput,
): Promise<PreparedLoyaltyCheckout | null> {
  const {
    appointments,
    subtotal,
    regularDiscountTotal,
    requestedRewardId,
    now,
  } = input;

  if (
    !isValidMoney(subtotal) ||
    subtotal === 0 ||
    !isValidMoney(regularDiscountTotal) ||
    regularDiscountTotal >= subtotal
  ) {
    throw new LoyaltyCheckoutRejected(
      "INVALID_FINANCIAL_AMOUNT",
      "Los valores de la venta no son válidos.",
    );
  }

  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_INVALID_CHECKOUT_TIMESTAMP");
  }

  if (requestedRewardId !== null && !isValidId(requestedRewardId)) {
    throw new LoyaltyCheckoutRejected(
      "INVALID_REWARD_ID",
      "La recompensa seleccionada no es válida.",
    );
  }

  const customerId = resolveLoyaltyCheckoutCustomer(appointments);

  if (customerId === null) {
    if (requestedRewardId !== null) {
      throw new LoyaltyCheckoutRejected(
        "CUSTOMER_ATTRIBUTION_AMBIGUOUS",
        "La recompensa debe pertenecer al cliente de la cita.",
      );
    }

    return null;
  }

  // Acquire the shared program lock first.

  const programResult = await loadLoyaltyProgram(tx, "SHARED");

  if (!programResult.success) {
    if (requestedRewardId !== null) {
      throw new LoyaltyCheckoutRejected(
        programResult.reason,
        programResult.message,
      );
    }

    return null;
  }

  const program = programResult.data;

  const operation = requestedRewardId === null ? "EARN_STAMP" : "REDEEM_REWARD";

  if (!canPerformLoyaltyOperation(program.status, operation)) {
    if (requestedRewardId !== null) {
      throw new LoyaltyCheckoutRejected(
        "PROGRAM_INACTIVE",
        "La recompensa no está disponible actualmente.",
      );
    }

    return null;
  }

  const pendingReferral = program.status === "ACTIVE"
    ? await lockPendingReferralForCheckout(tx, customerId)
    : null;

  // Acquire the membership lock and verify
  // the customer's registered phone and consent.

  const memberResult = await loadLoyaltyMemberByCustomerId(tx, customerId, now);

  if (!memberResult.success) {
    if (requestedRewardId !== null) {
      throw new LoyaltyCheckoutRejected(
        memberResult.reason,
        memberResult.message,
      );
    }

    return null;
  }

  const member = memberResult.data.member;

  let loyaltyDiscountTotal = 0;

  let protectedCommissionBaseAmount = 0;

  // Calculate the selected reward using trusted
  // server-side eligibility and immutable terms.

  if (requestedRewardId !== null) {
    const eligibility = await loadLoyaltyRedemptionEligibility(tx, {
      program,
      member,
      customerId,
      requestedRewardId,
      eligibleSubtotal: subtotal,
      regularDiscountTotal,
      now,
    });

    if (!eligibility.success) {
      throw new LoyaltyCheckoutRejected(
        eligibility.reason,
        eligibility.message,
      );
    }

    loyaltyDiscountTotal = eligibility.data.preview.discountAmount;

    protectedCommissionBaseAmount =
      eligibility.data.preview.protectedCommissionBaseAmount;
  }

  const financialResult = calculateLoyaltyCheckoutFinancials({
    subtotal,
    regularDiscountTotal,
    loyaltyDiscountTotal,
    protectedCommissionBaseAmount,
  });

  if (!financialResult.success) {
    throw new LoyaltyCheckoutRejected(
      financialResult.reason,
      financialResult.message,
    );
  }

  // Current checkout contains only validated
  // beauty services and add-ons.
  //
  // Tips and payment fees are not part of subtotal.
  // All appointments belong to the same customer.

  const purchaseResult = calculateLoyaltyPurchase({
    customerId,

    items: [
      {
        customerId,
        itemType: "SERVICE",
        itemId: null,
        amount: subtotal,
      },
    ],

    allocatedRegularDiscount: regularDiscountTotal,

    allocatedLoyaltyDiscount: loyaltyDiscountTotal,
  });

  if (!purchaseResult.success) {
    throw new LoyaltyCheckoutRejected(
      purchaseResult.reason,
      purchaseResult.message,
    );
  }

  return {
    program,
    member,
    customerId,
    requestedRewardId,
    purchase: purchaseResult.data,
    financials: financialResult.data,
    ...(pendingReferral ? { pendingReferral } : {}),
  };
}
