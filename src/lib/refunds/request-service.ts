import type { Prisma } from "@/generated/prisma/client";

import { canManageStaff } from "@/lib/auth-roles";

import { lockSaleRefund } from "./lock";

const MAX_AMOUNT = 2_147_483_647;

function validateId(value: number) {
  if (!Number.isSafeInteger(value) || value <= 0 || value > MAX_AMOUNT) {
    throw new Error("INVALID_REFUND_ID");
  }
}

function validateAmount(amount: number) {
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > MAX_AMOUNT) {
    throw new Error("INVALID_REFUND_AMOUNT");
  }
}

function validateReason(value: string): string {
  const reason = value.trim();

  if (!reason || reason.length > 500) {
    throw new Error("INVALID_REFUND_REASON");
  }

  return reason;
}

async function authorize(
  tx: Prisma.TransactionClient,
  userId: number,
  ownerOnly = false,
) {
  validateId(userId);

  const user = await tx.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      role: true,
      active: true,
    },
  });

  if (
    !user ||
    !user.active ||
    !canManageStaff(user.role) ||
    (ownerOnly && user.role !== "OWNER")
  ) {
    throw new Error("REFUND_FORBIDDEN");
  }

  return user;
}

// Must be called after acquiring the sale lock.
async function getAvailableAmount(
  tx: Prisma.TransactionClient,
  saleId: number,
  excludeRequestId?: number,
) {
  const sale = await tx.sale.findUnique({
    where: { id: saleId },
    select: { finalTotal: true },
  });

  if (!sale) {
    throw new Error("REFUND_SALE_NOT_FOUND");
  }

  const completed = await tx.saleRefund.aggregate({
    where: { saleId },
    _sum: { refundedAmount: true },
  });

  const reserved = await tx.saleRefundRequest.aggregate({
    where: {
      saleId,
      status: "APPROVED",
      ...(excludeRequestId !== undefined
        ? { id: { not: excludeRequestId } }
        : {}),
    },
    _sum: { approvedAmount: true },
  });

  return Math.max(
    0,
    sale.finalTotal -
      (completed._sum.refundedAmount ?? 0) -
      (reserved._sum.approvedAmount ?? 0),
  );
}

export async function createRefundRequest(
  tx: Prisma.TransactionClient,
  input: {
    saleId: number;
    amount: number;
    reason: string;
    actorUserId: number;
    idempotencyKey: string;
  },
) {
  validateId(input.saleId);
  validateAmount(input.amount);

  const reason = validateReason(input.reason);
  const key = input.idempotencyKey.trim();

  if (!key || key.length > 200) {
    throw new Error("INVALID_REFUND_IDEMPOTENCY_KEY");
  }

  await authorize(tx, input.actorUserId);
  await lockSaleRefund(tx, input.saleId);

  const existing = await tx.saleRefundRequest.findUnique({
    where: { idempotencyKey: key },
  });

  if (existing) {
    if (
      existing.saleId !== input.saleId ||
      existing.requestedAmount !== input.amount ||
      existing.reason !== reason ||
      existing.requestedByUserId !== input.actorUserId
    ) {
      throw new Error("REFUND_IDEMPOTENCY_CONFLICT");
    }

    return existing;
  }

  const available = await getAvailableAmount(tx, input.saleId);

  if (input.amount > available) {
    throw new Error("REFUND_AMOUNT_EXCEEDS_AVAILABLE");
  }

  return tx.saleRefundRequest.create({
    data: {
      saleId: input.saleId,
      requestedAmount: input.amount,
      reason,
      requestedByUserId: input.actorUserId,
      idempotencyKey: key,
    },
  });
}

export async function decideRefundRequest(
  tx: Prisma.TransactionClient,
  input: {
    requestId: number;
    actorUserId: number;
    decision: "APPROVE" | "REJECT" | "CANCEL";
    note?: string;
  },
) {
  validateId(input.requestId);

  if (
    input.decision !== "APPROVE" &&
    input.decision !== "REJECT" &&
    input.decision !== "CANCEL"
  ) {
    throw new Error("INVALID_REFUND_DECISION");
  }

  await authorize(tx, input.actorUserId, true);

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

  const note = input.note?.trim() || null;
  const now = new Date();

  if (note && note.length > 500) {
    throw new Error("INVALID_REFUND_NOTE");
  }

  if (input.decision === "APPROVE") {
    if (request.status === "APPROVED") {
      return request;
    }

    if (request.status !== "PENDING") {
      throw new Error("REFUND_REQUEST_NOT_PENDING");
    }

    const available = await getAvailableAmount(tx, request.saleId, request.id);

    if (request.requestedAmount > available) {
      throw new Error("REFUND_AMOUNT_EXCEEDS_AVAILABLE");
    }

    return tx.saleRefundRequest.update({
      where: { id: request.id },
      data: {
        status: "APPROVED",
        approvedAmount: request.requestedAmount,
        decidedByUserId: input.actorUserId,
        decidedAt: now,
        decisionNote: note,
      },
    });
  }

  if (input.decision === "REJECT") {
    if (request.status === "REJECTED") {
      return request;
    }

    if (request.status !== "PENDING") {
      throw new Error("REFUND_REQUEST_NOT_PENDING");
    }

    if (!note) {
      throw new Error("REFUND_REJECTION_REASON_REQUIRED");
    }

    return tx.saleRefundRequest.update({
      where: { id: request.id },
      data: {
        status: "REJECTED",
        decidedByUserId: input.actorUserId,
        decidedAt: now,
        decisionNote: note,
      },
    });
  }

  if (request.status === "CANCELLED") {
    return request;
  }

  if (request.status !== "PENDING" && request.status !== "APPROVED") {
    throw new Error("REFUND_REQUEST_CANNOT_BE_CANCELLED");
  }

  if (!note) {
    throw new Error("REFUND_CANCELLATION_REASON_REQUIRED");
  }

  return tx.saleRefundRequest.update({
    where: { id: request.id },
    data: {
      status: "CANCELLED",
      cancelledByUserId: input.actorUserId,
      cancelledAt: now,
      cancellationReason: note,
    },
  });
}
