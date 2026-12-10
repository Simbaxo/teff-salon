import type { Prisma } from "@/generated/prisma/client";

import { loadLoyaltyProgram } from "@/lib/loyalty/program-repository";
import { lockLoyaltyMembers } from "@/lib/loyalty/locks";
import { applyLoyaltySaleCorrection } from "@/lib/loyalty/sale-correction";
import { scheduleOptionalLoyaltyWalletSync } from "@/lib/loyalty/wallet-sync-safety";
import { lockSaleRefund } from "./lock";
import { loadRefundLoyaltyEvidence } from "./loyalty-evidence";
import { calculateRefundLoyaltyAmount } from "./loyalty-amount";

export async function reconcileRefundLoyalty(
  tx: Prisma.TransactionClient,
  input: {
    saleId: number;
    actorUserId: number;
  },
) {
  const { saleId, actorUserId } = input;

  const actor = await tx.user.findUnique({
    where: { id: actorUserId },
    select: {
      active: true,
      role: true,
    },
  });

  if (!actor?.active || actor.role !== "OWNER") {
    throw new Error("REFUND_FORBIDDEN");
  }

  await lockSaleRefund(tx, saleId);

  const program = await loadLoyaltyProgram(tx);

  const initial = await loadRefundLoyaltyEvidence(tx, saleId);

  if (initial.sale.refunds.length === 0) {
    throw new Error("REFUND_EVIDENCE_NOT_FOUND");
  }

  if (initial.hasLoyaltyActivity && !program.success) {
    throw new Error("REFUND_LOYALTY_PROGRAM_UNAVAILABLE");
  }

  await lockLoyaltyMembers(tx, initial.memberIds);

  const evidence = await loadRefundLoyaltyEvidence(tx, saleId);

  if (evidence.memberIds.join(",") !== initial.memberIds.join(",")) {
    throw new Error("REFUND_LOYALTY_STATE_CHANGED");
  }

  async function completeReconciliation() {
    return tx.saleRefund.updateMany({
      where: {
        saleId,
        loyaltyReconciliation: "PENDING",
      },
      data: {
        loyaltyReconciliation: "COMPLETED",
      },
    });
  }

  if (!evidence.hasLoyaltyActivity) {
    await completeReconciliation();

    return {
      status: "NO_LOYALTY_ACTIVITY" as const,
    };
  }

  if (!program.success) {
    throw new Error("REFUND_LOYALTY_PROGRAM_UNAVAILABLE");
  }

  const memberId = evidence.memberIds[0];

  if (
    !evidence.automaticReconciliationAllowed ||
    evidence.customerId === null
  ) {
    throw new Error("REFUND_ATTRIBUTION_REQUIRES_REVIEW");
  }

  const member = await tx.loyaltyMember.findUnique({
    where: { id: memberId },
    select: {
      customerId: true,
    },
  });

  if (!member || member.customerId !== evidence.customerId) {
    throw new Error("REFUND_MEMBER_REQUIRES_REVIEW");
  }

  const visit = evidence.sale.loyaltyQualifyingVisits.find(
    (row) => row.memberId === memberId,
  );

  // Full refunds leave no eligible spending.
  // Partial refunds require a reliable original snapshot.
  let correctedEligibleAmount = 0;

  if (!evidence.fullyRefunded) {
    if (!visit || visit.qualifyingAmount !== evidence.sale.finalTotal) {
      throw new Error("REFUND_AMOUNT_REQUIRES_REVIEW");
    }

    const corrected = calculateRefundLoyaltyAmount({
      originalEligibleAmount: visit.qualifyingAmount,
      cumulativeEligibleRefundAmount: evidence.cumulativeEligibleRefundAmount,
      originalMinimum: visit.minimumQualifyingPurchase,
    });

    correctedEligibleAmount = corrected.correctedEligibleAmount;
  }

  const correction = await applyLoyaltySaleCorrection(tx, {
    program: program.data,
    reconcilingRefundSaleId: saleId,
    memberId,
    saleId,
    correctedEligibleAmount,
    fullyRefunded: evidence.fullyRefunded,
    reason: `Conciliación de devolución de venta #${saleId}.`,
    actorUserId,
    now: new Date(),
  });

  const reconciliation = await completeReconciliation();

  // Changed corrections already schedule Wallet synchronization.
  // Otherwise, synchronize when refund restrictions are removed.
  if (reconciliation.count > 0 && correction.status !== "CORRECTED") {
    await scheduleOptionalLoyaltyWalletSync(tx, {
      memberId,
      now: new Date(),
    });
  }

  return {
    status: "RECONCILED" as const,
    correctedEligibleAmount,
    correction,
  };
}
