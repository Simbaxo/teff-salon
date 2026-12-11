import type { Prisma } from "@/generated/prisma/client";

import { REFERRAL_QUALIFYING_PURCHASE } from "@/lib/loyalty/referral-code";
import { isLoyaltyEligibleItem } from "@/lib/loyalty/purchase-eligibility";

export async function loadRefundLoyaltyEvidence(
  tx: Prisma.TransactionClient,
  saleId: number,
) {
  const sale = await tx.sale.findUnique({
    where: { id: saleId },
    select: {
      id: true,
      subtotal: true,
      discountTotal: true,
      finalTotal: true,

      saleAppointments: {
        select: {
          appointment: {
            select: {
              id: true,
              customerId: true,
              status: true,
            },
          },
        },
      },

      lineItems: {
        select: {
          id: true,
          itemType: true,
          unitPrice: true,
          appointmentId: true,
        },
      },

      loyaltyQualifyingVisits: true,

      loyaltyStamps: {
        select: {
          memberId: true,
        },
      },

      loyaltyRedemption: true,

      refunds: {
        select: {
          id: true,
          refundedAmount: true,
          items: true,
          payments: true,
        },
      },
    },
  });

  if (!sale) {
    throw new Error("REFUND_SALE_NOT_FOUND");
  }

  const memberIds = [
    ...new Set([
      ...sale.loyaltyQualifyingVisits.map((visit) => visit.memberId),
      ...sale.loyaltyStamps.map((stamp) => stamp.memberId),
      ...(sale.loyaltyRedemption ? [sale.loyaltyRedemption.memberId] : []),
    ]),
  ].sort((a, b) => a - b);

  const customerIds = [
    ...new Set(
      sale.saleAppointments.map(({ appointment }) => appointment.customerId),
    ),
  ];

  const appointmentIds = new Set(
    sale.saleAppointments.map(({ appointment }) => appointment.id),
  );

  let cumulativeRefundedAmount = 0;
  let cumulativeEligibleRefundAmount = 0;

  const refundedByItem = new Map<number, number>();

  for (const refund of sale.refunds) {
    const itemTotal = refund.items.reduce(
      (total, item) => total + item.refundedAmount,
      0,
    );

    const paymentTotal = refund.payments.reduce(
      (total, payment) => total + payment.amount,
      0,
    );

    if (
      itemTotal !== refund.refundedAmount ||
      paymentTotal !== refund.refundedAmount
    ) {
      throw new Error("REFUND_EVIDENCE_TOTAL_MISMATCH");
    }

    cumulativeRefundedAmount += refund.refundedAmount;

    for (const item of refund.items) {
      const original = sale.lineItems.find(
        (row) => row.id === item.originalLineItemId,
      );

      if (
        !original ||
        original.itemType !== item.itemType ||
        original.unitPrice !== item.originalUnitPrice ||
        isLoyaltyEligibleItem(original.itemType) !== item.loyaltyEligible
      ) {
        throw new Error("REFUND_ITEM_EVIDENCE_MISMATCH");
      }

      const cumulativeItemRefund =
        (refundedByItem.get(original.id) ?? 0) + item.refundedAmount;

      if (cumulativeItemRefund > original.unitPrice) {
        throw new Error("REFUND_ITEM_LIMIT_EXCEEDED");
      }

      refundedByItem.set(original.id, cumulativeItemRefund);

      if (item.loyaltyEligible) {
        cumulativeEligibleRefundAmount += item.refundedAmount;
      }
    }
  }

  if (
    cumulativeRefundedAmount > sale.finalTotal ||
    sale.subtotal - sale.discountTotal !== sale.finalTotal
  ) {
    throw new Error("REFUND_SALE_EVIDENCE_MISMATCH");
  }

  const fullyRefunded =
    cumulativeRefundedAmount === sale.finalTotal && sale.finalTotal > 0;

  const singleCustomer =
    customerIds.length === 1 &&
    sale.saleAppointments.every(
      ({ appointment }) => appointment.status === "COMPLETED",
    );

  const allItemsEligible =
    sale.lineItems.length > 0 &&
    sale.lineItems.every((item) => isLoyaltyEligibleItem(item.itemType));

  const itemAttributionValid = sale.lineItems.every(
    (item) =>
      item.appointmentId === null || appointmentIds.has(item.appointmentId),
  );

  const lineItemTotal = sale.lineItems.reduce(
    (total, item) => total + item.unitPrice,
    0,
  );

  const automaticReconciliationAllowed =
    singleCustomer &&
    allItemsEligible &&
    itemAttributionValid &&
    lineItemTotal === sale.subtotal &&
    memberIds.length === 1;

  return {
    sale,
    memberIds,

    customerId: singleCustomer ? customerIds[0] : null,

    cumulativeRefundedAmount,
    cumulativeEligibleRefundAmount,
    fullyRefunded,

    hasLoyaltyActivity: memberIds.length > 0,

    automaticReconciliationAllowed,
  };
}

export async function loadReferralRefundImpact(
  tx: Prisma.TransactionClient,
  saleId: number,
  referredMemberId: number,
) {
  const evidence = await loadRefundLoyaltyEvidence(tx, saleId);
  if (evidence.sale.refunds.length === 0) return null;

  const visit = evidence.sale.loyaltyQualifyingVisits.find(
    (row) => row.memberId === referredMemberId && row.source === "CHECKOUT",
  );
  if (!visit || visit.qualifyingAmount !== evidence.sale.finalTotal) {
    throw new Error("REFUND_REFERRAL_VISIT_MISMATCH");
  }

  const correctedEligibleAmount = evidence.fullyRefunded
    ? 0
    : visit.qualifyingAmount - evidence.cumulativeEligibleRefundAmount;
  return correctedEligibleAmount < REFERRAL_QUALIFYING_PURCHASE
    ? { correctedEligibleAmount, fullyRefunded: evidence.fullyRefunded }
    : null;
}
