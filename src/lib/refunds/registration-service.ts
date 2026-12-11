import type {
  Prisma,
  SaleRefundPaymentMethod,
} from "@/generated/prisma/client";
import { lockCashbox } from "@/lib/cashbox/lock";
import { isCashboxWriteEnabled } from "@/lib/cashbox/is-write-enabled";
import { invalidateRefundedReferralReward } from "./referral-reward";
import { lockSaleRefund } from "./lock";
import { scheduleRefundWalletSync } from "./wallet-sync";
import { isLoyaltyEligibleItem } from "@/lib/loyalty/purchase-eligibility";

type RefundPaymentInput = {
  originalPaymentId: number;
  paymentMethod: SaleRefundPaymentMethod;
  amount: number;
  paymentReference?: string;
};

type RefundItemInput = {
  originalLineItemId: number;
  amount: number;
};

type RegisterRefundInput = {
  requestId: number;
  actorUserId: number;
  evidenceReference: string;
  evidenceNote?: string;
  idempotencyKey: string;
  payments: RefundPaymentInput[];
  items: RefundItemInput[];
};

const MAX_INT = 2_147_483_647;

function validPositiveInteger(value: number) {
  return Number.isSafeInteger(value) && value > 0 && value <= MAX_INT;
}

const paymentMethods = ["CASH", "BOLD", "TRANSFER", "OTHER"] as const;

// Internal transaction service.
// Records refunds already completed outside TEFF.
// Never initiates a financial payment.
export async function registerCompletedRefund(
  tx: Prisma.TransactionClient,
  input: RegisterRefundInput,
) {
  if (
    !validPositiveInteger(input.requestId) ||
    !validPositiveInteger(input.actorUserId)
  ) {
    throw new Error("INVALID_REFUND_ID");
  }

  const key = input.idempotencyKey.trim();
  const evidenceReference = input.evidenceReference.trim();
  const evidenceNote = input.evidenceNote?.trim() || null;

  if (
    !key ||
    key.length > 200 ||
    !evidenceReference ||
    evidenceReference.length > 255 ||
    (evidenceNote && evidenceNote.length > 500)
  ) {
    throw new Error("INVALID_REFUND_EVIDENCE");
  }

  if (
    !Array.isArray(input.payments) ||
    input.payments.length === 0 ||
    !Array.isArray(input.items) ||
    input.items.length === 0
  ) {
    throw new Error("REFUND_ALLOCATIONS_REQUIRED");
  }

  const payments = input.payments.map((payment) => ({
    ...payment,
    paymentReference: payment.paymentReference?.trim() || null,
  }));

  const items = input.items;

  const user = await tx.user.findUnique({
    where: { id: input.actorUserId },
    select: {
      active: true,
      role: true,
    },
  });

  if (!user?.active || user.role !== "OWNER") {
    throw new Error("REFUND_FORBIDDEN");
  }

  const initial = await tx.saleRefundRequest.findUnique({
    where: { id: input.requestId },
    select: { saleId: true },
  });

  if (!initial) {
    throw new Error("REFUND_REQUEST_NOT_FOUND");
  }

  await lockSaleRefund(tx, initial.saleId);

  const request = await tx.saleRefundRequest.findUnique({
    where: { id: input.requestId },
  });

  if (!request) {
    throw new Error("REFUND_REQUEST_NOT_FOUND");
  }

  const existing = await tx.saleRefund.findUnique({
    where: { idempotencyKey: key },
    include: {
      payments: true,
      items: true,
    },
  });

  if (existing) {
    const paymentMatches =
      existing.payments.length === payments.length &&
      payments.every((payment) =>
        existing.payments.some(
          (saved) =>
            saved.originalPaymentId === payment.originalPaymentId &&
            saved.paymentMethod === payment.paymentMethod &&
            saved.amount === payment.amount &&
            saved.paymentReference === payment.paymentReference,
        ),
      );

    const itemMatches =
      existing.items.length === items.length &&
      items.every((item) =>
        existing.items.some(
          (saved) =>
            saved.originalLineItemId === item.originalLineItemId &&
            saved.refundedAmount === item.amount,
        ),
      );

    if (
      existing.requestId !== request.id ||
      existing.recordedByUserId !== input.actorUserId ||
      existing.evidenceReference !== evidenceReference ||
      existing.evidenceNote !== evidenceNote ||
      !paymentMatches ||
      !itemMatches ||
      new Set(payments.map((p) => p.originalPaymentId)).size !==
        payments.length ||
      new Set(items.map((i) => i.originalLineItemId)).size !== items.length
    ) {
      throw new Error("REFUND_IDEMPOTENCY_CONFLICT");
    }

    return existing;
  }

  if (request.status !== "APPROVED" || request.approvedAmount === null) {
    throw new Error("REFUND_REQUEST_NOT_APPROVED");
  }

  const amount = request.approvedAmount;

  if (!validPositiveInteger(amount)) {
    throw new Error("INVALID_REFUND_AMOUNT");
  }

  const sale = await tx.sale.findUnique({
    where: { id: request.saleId },
    include: {
      payments: true,
      lineItems: true,
    },
  });

  if (!sale) {
    throw new Error("REFUND_SALE_NOT_FOUND");
  }

  const previous = await tx.saleRefund.aggregate({
    where: { saleId: sale.id },
    _sum: { refundedAmount: true },
  });

  const previouslyRefunded = previous._sum.refundedAmount ?? 0;

  const cumulative = previouslyRefunded + amount;

  if (cumulative > sale.finalTotal) {
    throw new Error("REFUND_AMOUNT_EXCEEDS_AVAILABLE");
  }

  const paymentIds = new Set<number>();
  const itemIds = new Set<number>();

  let paymentTotal = 0;
  let itemTotal = 0;

  for (const payment of payments) {
    if (
      !validPositiveInteger(payment.originalPaymentId) ||
      !validPositiveInteger(payment.amount) ||
      !paymentMethods.includes(payment.paymentMethod) ||
      paymentIds.has(payment.originalPaymentId)
    ) {
      throw new Error("INVALID_REFUND_PAYMENT");
    }

    paymentIds.add(payment.originalPaymentId);

    const original = sale.payments.find(
      (row) => row.id === payment.originalPaymentId,
    );

    if (!original) {
      throw new Error("REFUND_PAYMENT_NOT_FOUND");
    }

    const refunded = await tx.saleRefundPayment.aggregate({
      where: {
        originalPaymentId: original.id,
      },
      _sum: { amount: true },
    });

    if ((refunded._sum.amount ?? 0) + payment.amount > original.amount) {
      throw new Error("REFUND_PAYMENT_LIMIT_EXCEEDED");
    }

    if (payment.paymentMethod !== "CASH" && !payment.paymentReference) {
      throw new Error("REFUND_PAYMENT_REFERENCE_REQUIRED");
    }

    if (payment.paymentReference && payment.paymentReference.length > 255) {
      throw new Error("INVALID_REFUND_PAYMENT_REFERENCE");
    }

    paymentTotal += payment.amount;
  }

  for (const item of items) {
    if (
      !validPositiveInteger(item.originalLineItemId) ||
      !validPositiveInteger(item.amount) ||
      itemIds.has(item.originalLineItemId)
    ) {
      throw new Error("INVALID_REFUND_ITEM");
    }

    itemIds.add(item.originalLineItemId);

    const original = sale.lineItems.find(
      (row) => row.id === item.originalLineItemId,
    );

    if (!original) {
      throw new Error("REFUND_ITEM_NOT_FOUND");
    }

    const refunded = await tx.saleRefundItem.aggregate({
      where: {
        originalLineItemId: original.id,
      },
      _sum: { refundedAmount: true },
    });

    if (
      (refunded._sum.refundedAmount ?? 0) + item.amount >
      original.unitPrice
    ) {
      throw new Error("REFUND_ITEM_LIMIT_EXCEEDED");
    }

    itemTotal += item.amount;
  }

  if (paymentTotal !== amount || itemTotal !== amount) {
    throw new Error("REFUND_ALLOCATION_TOTAL_MISMATCH");
  }

  const cashTotal = payments
    .filter((payment) => payment.paymentMethod === "CASH")
    .reduce((total, payment) => total + payment.amount, 0);

  if (cashTotal > 0) {
    if (!isCashboxWriteEnabled()) {
      throw new Error("CASHBOX_WRITES_DISABLED");
    }

    await lockCashbox(tx);

    const cashbox = await tx.cashbox.findUnique({
      where: { id: 1 },
      select: { id: true },
    });

    if (!cashbox) {
      throw new Error("REFUND_CASHBOX_NOT_INITIALIZED");
    }
  }

  const now = new Date();

  const refund = await tx.saleRefund.create({
    data: {
      saleId: sale.id,
      requestId: request.id,

      originalSaleTotal: sale.finalTotal,
      previouslyRefundedAmount: previouslyRefunded,
      refundedAmount: amount,
      cumulativeRefundedAmount: cumulative,
      remainingSaleAmount: sale.finalTotal - cumulative,

      reason: request.reason,

      evidenceType: "MANUAL_VERIFIED",
      evidenceReference,
      evidenceNote,

      refundedAt: now,
      recordedAt: now,
      recordedByUserId: input.actorUserId,

      loyaltyReconciliation: "PENDING",
      commissionReconciliation: "PENDING",

      idempotencyKey: key,
    },
  });

  for (const payment of payments) {
    let cashMovementId: number | null = null;

    if (payment.paymentMethod === "CASH") {
      const movement = await tx.cashMovement.create({
        data: {
          cashboxId: 1,
          type: "CASH_ADJUSTMENT_OUT",
          amount: -payment.amount,
          description: `Devolución de venta #${sale.id}`,
          recordedById: input.actorUserId,
          idempotencyKey: `sale-refund:${refund.id}:${payment.originalPaymentId}`,
        },
        select: { id: true },
      });

      cashMovementId = movement.id;
    }

    await tx.saleRefundPayment.create({
      data: {
        refundId: refund.id,
        saleId: sale.id,
        originalPaymentId: payment.originalPaymentId,
        paymentMethod: payment.paymentMethod,
        amount: payment.amount,
        paymentReference: payment.paymentReference,
        cashMovementId,
      },
    });
  }

  for (const item of items) {
    const original = sale.lineItems.find(
      (row) => row.id === item.originalLineItemId,
    )!;

    await tx.saleRefundItem.create({
      data: {
        refundId: refund.id,
        saleId: sale.id,
        originalLineItemId: original.id,
        itemType: original.itemType,
        originalUnitPrice: original.unitPrice,
        refundedAmount: item.amount,
        loyaltyEligible: isLoyaltyEligibleItem(original.itemType),
      },
    });
  }

  await tx.saleRefundRequest.update({
    where: { id: request.id },
    data: {
      status: "COMPLETED",
    },
  });

  await invalidateRefundedReferralReward(tx, {
    saleId: sale.id, actorUserId: input.actorUserId, now,
  });

  // Pending refund reconciliation may temporarily
  // restrict the affected members' Rewards benefits.
  await scheduleRefundWalletSync(tx, {
    saleId: sale.id,
    now,
  });

  return tx.saleRefund.findUniqueOrThrow({
    where: { id: refund.id },
    include: {
      payments: true,
      items: true,
    },
  });
}
