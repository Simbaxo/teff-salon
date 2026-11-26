import { createHash } from "node:crypto";

import { resolveSaleItemCustomer } from "../technicians/resolve-sale-item-customer";

import { isLoyaltyEligibleItem } from "./purchase-eligibility";

import { getLoyaltyLocalDate, isValidLoyaltyCalendarDate } from "./dates";

import type { HistoricalSaleCandidate } from "./historical-import";

type HistoricalCustomer = {
  id: number;
  name: string;
  phone: string | null;
};

type HistoricalAppointment = {
  id: number;
  customerId: number;
  customer: HistoricalCustomer;
  visitDate: string;
  startTime: string;
  status: string;
};

export type HistoricalSaleEvidenceInput = {
  id: number;

  subtotal: number;
  discountTotal: number;
  finalTotal: number;

  createdAt: Date;

  appointments: readonly HistoricalAppointment[];

  lineItems: readonly {
    id: number;
    itemType: string;
    unitPrice: number;
    appointmentId: number | null;
  }[];

  payments: readonly {
    id: number;
    amount: number;
  }[];

  hasLoyaltyRedemption: boolean;
  alreadyCredited: boolean;
  hasPendingReview: boolean;
  hasCorrectionEvidence: boolean;
};

export type HistoricalEvidenceFailureReason =
  | "INVALID_SALE_ID"
  | "NO_APPOINTMENTS"
  | "SALE_NOT_COMPLETED"
  | "CUSTOMER_NOT_IDENTIFIED"
  | "AMBIGUOUS_CUSTOMER_ATTRIBUTION"
  | "AMBIGUOUS_VISIT_DATE"
  | "INVALID_VISIT_DATE"
  | "INVALID_FINANCIAL_AMOUNT"
  | "NO_ELIGIBLE_ITEMS"
  | "UNSUPPORTED_ITEM_TYPE"
  | "PAYMENT_MISMATCH"
  | "UNEXPECTED_LOYALTY_REDEMPTION"
  | "ALREADY_CREDITED"
  | "PENDING_ADMINISTRATIVE_REVIEW"
  | "CORRECTED_PURCHASE";

type HistoricalEvidenceSuccess = {
  success: true;

  candidate: HistoricalSaleCandidate;

  customerName: string;

  visitedAt: Date;

  sourceFingerprint: string;
};

type HistoricalEvidenceFailure = {
  success: false;

  saleId: number;

  reason: HistoricalEvidenceFailureReason;

  requiresOwnerReview: boolean;
};

export type HistoricalSaleEvidenceResult =
  | HistoricalEvidenceSuccess
  | HistoricalEvidenceFailure;

const MAX_DATABASE_INTEGER = 2_147_483_647;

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
  saleId: number,
  reason: HistoricalEvidenceFailureReason,
  requiresOwnerReview = false,
): HistoricalEvidenceFailure {
  return {
    success: false,
    saleId,
    reason,
    requiresOwnerReview,
  };
}

function isIdentifiableCustomer(customer: HistoricalCustomer): boolean {
  return (
    isValidId(customer.id) &&
    typeof customer.phone === "string" &&
    /^\+[1-9]\d{7,14}$/.test(customer.phone)
  );
}

function isValidStartTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

// Generate a deterministic fingerprint from trusted
// financial and customer attribution evidence.
//
// Do not include customer names, phone numbers,
// payment credentials or authentication information.

export function fingerprintHistoricalSale(
  input: HistoricalSaleEvidenceInput,
): string {
  const evidence = {
    schemaVersion: 1,

    saleId: input.id,

    subtotal: input.subtotal,
    discountTotal: input.discountTotal,
    finalTotal: input.finalTotal,

    createdAt: input.createdAt.toISOString(),

    appointments: [...input.appointments]
      .sort((a, b) => a.id - b.id)
      .map((appointment) => ({
        id: appointment.id,
        customerId: appointment.customerId,
        customerRecordId: appointment.customer.id,
        visitDate: appointment.visitDate,
        startTime: appointment.startTime,
        status: appointment.status,
      })),

    lineItems: [...input.lineItems]
      .sort((a, b) => a.id - b.id)
      .map((item) => ({
        id: item.id,
        itemType: item.itemType,
        unitPrice: item.unitPrice,
        appointmentId: item.appointmentId,
      })),

    payments: [...input.payments]
      .sort((a, b) => a.id - b.id)
      .map((payment) => ({
        id: payment.id,
        amount: payment.amount,
      })),

    hasLoyaltyRedemption: input.hasLoyaltyRedemption,

    hasPendingReview: input.hasPendingReview,

    hasCorrectionEvidence: input.hasCorrectionEvidence,
  };

  return createHash("sha256").update(JSON.stringify(evidence)).digest("hex");
}

// Evaluate trusted, persisted historical sale evidence.
//
// This function does not query the database,
// create memberships or modify any financial records.

export function evaluateHistoricalSaleEvidence(
  input: HistoricalSaleEvidenceInput,
): HistoricalSaleEvidenceResult {
  const saleId = input.id;

  if (!isValidId(saleId)) {
    return reject(saleId, "INVALID_SALE_ID", true);
  }

  if (input.hasPendingReview) {
    return reject(saleId, "PENDING_ADMINISTRATIVE_REVIEW", true);
  }

  if (input.hasCorrectionEvidence) {
    return reject(saleId, "CORRECTED_PURCHASE", true);
  }

  if (input.alreadyCredited) {
    return reject(saleId, "ALREADY_CREDITED");
  }

  if (input.hasLoyaltyRedemption) {
    return reject(saleId, "UNEXPECTED_LOYALTY_REDEMPTION", true);
  }

  if (input.appointments.length === 0) {
    return reject(saleId, "NO_APPOINTMENTS", true);
  }

  const appointmentIds = new Set(
    input.appointments.map((appointment) => appointment.id),
  );

  if (
    appointmentIds.size !== input.appointments.length ||
    input.appointments.some(
      (appointment) =>
        !isValidId(appointment.id) ||
        !isValidId(appointment.customerId) ||
        appointment.customer.id !== appointment.customerId,
    )
  ) {
    return reject(saleId, "AMBIGUOUS_CUSTOMER_ATTRIBUTION", true);
  }

  if (
    input.appointments.some((appointment) => appointment.status !== "COMPLETED")
  ) {
    return reject(saleId, "SALE_NOT_COMPLETED", true);
  }

  // Phase 1 supports multiple appointments
  // for one customer, but not mixed customers.

  const customerIds = new Set(
    input.appointments.map((appointment) => appointment.customerId),
  );

  if (customerIds.size !== 1) {
    return reject(saleId, "AMBIGUOUS_CUSTOMER_ATTRIBUTION", true);
  }

  const customer = input.appointments[0].customer;

  if (
    input.appointments.some(
      (appointment) =>
        !isIdentifiableCustomer(appointment.customer) ||
        appointment.customer.phone !== customer.phone,
    )
  ) {
    return reject(saleId, "CUSTOMER_NOT_IDENTIFIED", true);
  }

  // The database adapter must supply the verified
  // Colombia-local appointment calendar date.

  const visitDates = new Set(
    input.appointments.map((appointment) => appointment.visitDate),
  );

  if (visitDates.size !== 1) {
    return reject(saleId, "AMBIGUOUS_VISIT_DATE", true);
  }

  const visitDate = input.appointments[0].visitDate;

  if (
    !isValidLoyaltyCalendarDate(visitDate) ||
    input.appointments.some(
      (appointment) => !isValidStartTime(appointment.startTime),
    )
  ) {
    return reject(saleId, "INVALID_VISIT_DATE", true);
  }

  const earliestStartTime = input.appointments
    .map((appointment) => appointment.startTime)
    .sort()[0];

  const visitedAt = new Date(`${visitDate}T${earliestStartTime}:00-05:00`);

  if (
    !Number.isFinite(visitedAt.getTime()) ||
    getLoyaltyLocalDate(visitedAt) !== visitDate
  ) {
    return reject(saleId, "INVALID_VISIT_DATE", true);
  }

  if (
    !(input.createdAt instanceof Date) ||
    !Number.isFinite(input.createdAt.getTime()) ||
    !isValidMoney(input.subtotal) ||
    !isValidMoney(input.discountTotal) ||
    !isValidMoney(input.finalTotal) ||
    input.subtotal === 0 ||
    input.discountTotal > input.subtotal ||
    input.subtotal - input.discountTotal !== input.finalTotal
  ) {
    return reject(saleId, "INVALID_FINANCIAL_AMOUNT", true);
  }

  if (input.lineItems.length === 0) {
    return reject(saleId, "NO_ELIGIBLE_ITEMS", true);
  }

  const lineItemIds = new Set(input.lineItems.map((item) => item.id));

  if (
    lineItemIds.size !== input.lineItems.length ||
    input.lineItems.some(
      (item) => !isValidId(item.id) || !isValidMoney(item.unitPrice),
    )
  ) {
    return reject(saleId, "INVALID_FINANCIAL_AMOUNT", true);
  }

  // Do not estimate discount allocations for
  // mixed eligible and non-eligible purchases.

  if (input.lineItems.some((item) => !isLoyaltyEligibleItem(item.itemType))) {
    return reject(saleId, "UNSUPPORTED_ITEM_TYPE", true);
  }

  const lineItemTotal = input.lineItems.reduce(
    (total, item) => total + item.unitPrice,
    0,
  );

  if (!isValidMoney(lineItemTotal) || lineItemTotal !== input.subtotal) {
    return reject(saleId, "INVALID_FINANCIAL_AMOUNT", true);
  }

  const paymentIds = new Set(input.payments.map((payment) => payment.id));

  if (
    paymentIds.size !== input.payments.length ||
    input.payments.some(
      (payment) => !isValidId(payment.id) || !isValidMoney(payment.amount),
    )
  ) {
    return reject(saleId, "PAYMENT_MISMATCH", true);
  }

  const paymentTotal = input.payments.reduce(
    (total, payment) => total + payment.amount,
    0,
  );

  if (!isValidMoney(paymentTotal) || paymentTotal !== input.finalTotal) {
    return reject(saleId, "PAYMENT_MISMATCH", true);
  }

  const appointmentsById = new Map(
    input.appointments.map((appointment) => [appointment.id, appointment]),
  );

  const items: HistoricalSaleCandidate["purchase"]["items"][number][] = [];

  for (const item of input.lineItems) {
    const appointment =
      item.appointmentId === null
        ? null
        : appointmentsById.get(item.appointmentId);

    // A direct attribution must reference an
    // appointment actually belonging to this sale.

    if (item.appointmentId !== null && !appointment) {
      return reject(saleId, "AMBIGUOUS_CUSTOMER_ATTRIBUTION", true);
    }

    const resolved = resolveSaleItemCustomer({
      appointment: appointment ?? null,

      sale: {
        saleAppointments: input.appointments.map((appointment) => ({
          appointment,
        })),
      },
    });

    if (resolved.status !== "RESOLVED" || resolved.customerId !== customer.id) {
      return reject(saleId, "AMBIGUOUS_CUSTOMER_ATTRIBUTION", true);
    }

    items.push({
      itemId: item.id,
      itemType: item.itemType,
      customerId: customer.id,
      amount: item.unitPrice,
    });
  }

  return {
    success: true,

    customerName: customer.name,

    visitedAt,

    sourceFingerprint: fingerprintHistoricalSale(input),

    candidate: {
      saleId,

      customerId: customer.id,

      visitDate,

      saleCompleted: true,

      hasIdentifiableCustomer: true,

      attributionAmbiguous: false,

      alreadyCredited: false,

      purchase: {
        items,

        allocatedRegularDiscount: input.discountTotal,

        allocatedLoyaltyDiscount: 0,
      },
    },
  };
}
