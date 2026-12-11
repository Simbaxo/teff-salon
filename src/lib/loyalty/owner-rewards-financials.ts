import "server-only";

import type { LoyaltyRewardType, Prisma } from "@/generated/prisma/client";

import { calculateLoyaltyDiscount } from "./discounts";

import { isValidLoyaltyCommissionPolicy } from "./commission-policy";

import type { RewardsReportingRange } from "./owner-reporting-period";

const redemptionSelect = {
  id: true,
  saleId: true,
  status: true,
  reversedAt: true,
  eligibleSubtotal: true,
  discountPercent: true,
  maximumDiscount: true,
  minimumPurchase: true,
  discountAmount: true,
  finalEligibleAmount: true,
  protectedCommissionBaseAmount: true,

  reviewCases: {
    where: { status: "PENDING" },
    select: { id: true },
    take: 1,
  },

  reward: {
    select: {
      type: true,
      protectTechnicianCommissions: true,
      discountPercent: true,
      maximumDiscount: true,
      minimumPurchase: true,
    },
  },

  sale: {
    select: {
      id: true,
      subtotal: true,
      discountTotal: true,
      finalTotal: true,

      commissions: {
        select: {
          employeeId: true,
          commissionBase: true,
          commissionRate: true,
          commissionAmount: true,
          status: true,
        },
      },

      lineItems: {
        select: {
          employeeId: true,
          unitPrice: true,
          itemType: true,
        },
      },

      refunds: {
      select: { refundedAt: true },
      orderBy: { refundedAt: "asc" },
      take: 1,
    },

    loyaltyReviewCases: {
        where: {
          status: "PENDING",
        },

        select: {
          id: true,
        },

        take: 1,
      },
    },
  },
} satisfies Prisma.LoyaltyRedemptionSelect;

type RedemptionRecord = Prisma.LoyaltyRedemptionGetPayload<{
  select: typeof redemptionSelect;
}>;

type Allocation = {
  teffCost: number;
  technicianCost: number;
  protectedCommissionBase: number;
  protectedCommissionAmount: number;
  actualCommission: number;
  retainedRevenue: number;
};

type FinancialTotals = {
  redemptions: number;
  discounts: number;
  reconciledRedemptions: number;
  reconciledDiscounts: number;
  teffCost: number;
  technicianCost: number;
  unreconciledRedemptions: number;
  unreconciledDiscounts: number;
  reviewRedemptions: number;
  reviewDiscounts: number;
  protectedCommissionBase: number;
  protectedCommissionAmount: number;
  actualCommission: number;
  retainedRevenue: number;
};

function emptyTotals(): FinancialTotals {
  return {
    redemptions: 0,
    discounts: 0,
    reconciledRedemptions: 0,
    reconciledDiscounts: 0,
    teffCost: 0,
    technicianCost: 0,
    unreconciledRedemptions: 0,
    unreconciledDiscounts: 0,
    reviewRedemptions: 0,
    reviewDiscounts: 0,
    protectedCommissionBase: 0,
    protectedCommissionAmount: 0,
    actualCommission: 0,
    retainedRevenue: 0,
  };
}

function validMoney(value: number) {
  return Number.isSafeInteger(value) && value >= 0 && value <= 2_147_483_647;
}

function reconcileRedemption(redemption: RedemptionRecord): Allocation | null {
  const { sale, reward } = redemption;

  if (
    redemption.status !== "COMPLETED" ||
    redemption.reversedAt !== null ||
    !isValidLoyaltyCommissionPolicy(
      reward.type,
      reward.protectTechnicianCommissions,
    )
  ) {
    return null;
  }

  const calculated = calculateLoyaltyDiscount(
    redemption.eligibleSubtotal,
    reward,
  );

  if (!calculated.success) {
    return null;
  }

  const expected = calculated.data;

  // Verify the immutable redemption snapshot
  // against the original issued reward.

  if (
    redemption.discountPercent !== reward.discountPercent ||
    redemption.maximumDiscount !== reward.maximumDiscount ||
    redemption.minimumPurchase !== reward.minimumPurchase ||
    redemption.discountAmount !== expected.discountAmount ||
    redemption.finalEligibleAmount !== expected.finalEligibleAmount ||
    redemption.protectedCommissionBaseAmount !==
      expected.protectedCommissionBaseAmount
  ) {
    return null;
  }

  // Validate sale financials.

  if (
    ![sale.subtotal, sale.discountTotal, sale.finalTotal].every(validMoney) ||
    sale.finalTotal <= 0 ||
    sale.subtotal - sale.discountTotal !== sale.finalTotal ||
    sale.discountTotal !== redemption.discountAmount ||
    redemption.eligibleSubtotal > sale.subtotal ||
    sale.commissions.length === 0
  ) {
    return null;
  }

  // Verify the original historical commission
  // records without hardcoding a commission rate.

  const employeeIds = new Set<number>();

  let commissionBaseTotal = 0;
  let actualCommission = 0;

  for (const commission of sale.commissions) {
    if (
      !Number.isSafeInteger(commission.employeeId) ||
      commission.employeeId <= 0 ||
      employeeIds.has(commission.employeeId) ||
      !validMoney(commission.commissionBase) ||
      !validMoney(commission.commissionAmount) ||
      !Number.isSafeInteger(commission.commissionRate) ||
      commission.commissionRate < 0 ||
      commission.commissionRate > 100 ||
      !["PENDING", "PAID"].includes(commission.status) ||
      commission.commissionAmount !==
        Math.round(
          commission.commissionBase * (commission.commissionRate / 100),
        )
    ) {
      return null;
    }

    employeeIds.add(commission.employeeId);

    commissionBaseTotal += commission.commissionBase;

    actualCommission += commission.commissionAmount;
  }

  if (
    commissionBaseTotal !==
    sale.finalTotal + redemption.protectedCommissionBaseAmount
  ) {
    return null;
  }

  // Reconstruct original commissionable revenue.

  if (
    sale.lineItems.length === 0 ||
    sale.lineItems.some(
      (item) =>
        !validMoney(item.unitPrice) ||
        !["SERVICE", "ADDON"].includes(item.itemType),
    )
  ) {
    return null;
  }

  const lineItemTotal = sale.lineItems.reduce(
    (sum, item) => sum + item.unitPrice,
    0,
  );

  if (lineItemTotal !== sale.subtotal) {
    return null;
  }

  const originalRevenue = new Map<number, number>();

  const fullyAttributed = sale.lineItems.every(
    (item) => item.employeeId !== null,
  );

  const legacyItems = sale.lineItems.every((item) => item.employeeId === null);

  if (fullyAttributed) {
    for (const item of sale.lineItems) {
      const employeeId = item.employeeId;

      if (employeeId === null || !employeeIds.has(employeeId)) {
        return null;
      }

      originalRevenue.set(
        employeeId,
        (originalRevenue.get(employeeId) ?? 0) + item.unitPrice,
      );
    }
  } else if (legacyItems && sale.commissions.length === 1) {
    originalRevenue.set(sale.commissions[0].employeeId, sale.subtotal);
  } else {
    // Mixed or multi-technician legacy attribution
    // cannot be reconstructed with sufficient certainty.

    return null;
  }

  let originalCommission = 0;

  for (const commission of sale.commissions) {
    const revenue = originalRevenue.get(commission.employeeId);

    if (revenue === undefined || commission.commissionBase > revenue) {
      return null;
    }

    // Protected milestone rewards must preserve
    // every technician's original revenue.

    if (
      reward.protectTechnicianCommissions &&
      commission.commissionBase !== revenue
    ) {
      return null;
    }

    originalCommission += Math.round(
      revenue * (commission.commissionRate / 100),
    );
  }

  const technicianCost = originalCommission - actualCommission;

  const teffCost = redemption.discountAmount - technicianCost;

  if (
    !validMoney(technicianCost) ||
    !validMoney(teffCost) ||
    (reward.protectTechnicianCommissions && technicianCost !== 0)
  ) {
    return null;
  }

  let protectedCommissionAmount = 0;

  // Report the exact commission preserved for a
  // single-technician protected reward.
  //
  // Multi-technician protection is not separately
  // quantified until its counterfactual allocation
  // and rounding can be reconstructed reliably.

  if (reward.protectTechnicianCommissions && sale.commissions.length === 1) {
    const commission = sale.commissions[0];

    const unprotectedCommission = Math.round(
      sale.finalTotal * (commission.commissionRate / 100),
    );

    protectedCommissionAmount = actualCommission - unprotectedCommission;
  }

  return {
    teffCost,
    technicianCost,

    protectedCommissionBase: redemption.protectedCommissionBaseAmount,

    protectedCommissionAmount,

    actualCommission,

    retainedRevenue: sale.finalTotal - actualCommission,
  };
}

function addAllocation(
  totals: FinancialTotals,
  discount: number,
  allocation: Allocation,
) {
  totals.reconciledRedemptions++;

  totals.reconciledDiscounts += discount;

  totals.teffCost += allocation.teffCost;

  totals.technicianCost += allocation.technicianCost;

  totals.protectedCommissionBase += allocation.protectedCommissionBase;

  totals.protectedCommissionAmount += allocation.protectedCommissionAmount;

  totals.actualCommission += allocation.actualCommission;

  totals.retainedRevenue += allocation.retainedRevenue;
}

export async function loadOwnerRewardsFinancials(
  tx: Prisma.TransactionClient,
  range: RewardsReportingRange,
  now: Date,
) {
  const totals = emptyTotals();

  const byType = {
    WELCOME: emptyTotals(),
    VISIT_MILESTONE: emptyTotals(),
    BIRTHDAY: emptyTotals(),
    REFERRAL: emptyTotals(),
    MANUAL: emptyTotals(),
  } satisfies Record<LoyaltyRewardType, FinancialTotals>;

  const exceptions: {
    saleId: number;
    redemptionId: number;
    discount: number;
    reason: string;
  }[] = [];

  let reversedRedemptions = 0;
  let reversedDiscounts = 0;
  let refundedRedemptions = 0;
  let refundedDiscounts = 0;

  let unquantifiedProtectedRedemptions = 0;

  // Bounded batches avoid loading every historical
  // redemption and its financial records at once.

  const batchSize = 250;
  let lastId = 0;

  while (true) {
    const redemptions = await tx.loyaltyRedemption.findMany({
      where: {
        id: {
          gt: lastId,
        },

        redeemedAt: {
          gte: range.start,
          lt: range.endExclusive,
          lte: now,
        },
      },

      select: redemptionSelect,

      orderBy: {
        id: "asc",
      },

      take: batchSize,
    });

    for (const redemption of redemptions) {
      const discount = redemption.discountAmount;

      const category = byType[redemption.reward.type];

      if (redemption.status === "REVERSED") {
        reversedRedemptions++;
        reversedDiscounts += discount;
        continue;
      }

      const targets = [totals, category];

      if (
        redemption.status === "REQUIRES_REVIEW" ||
        redemption.reviewCases.length > 0 ||
        redemption.sale.loyaltyReviewCases.length > 0
      ) {
        for (const target of targets) {
          target.reviewRedemptions++;
          target.reviewDiscounts += discount;
        }

        if (exceptions.length < 20) {
          exceptions.push({
            saleId: redemption.saleId,
            redemptionId: redemption.id,
            discount,
            reason: "Caso pendiente de revisión",
          });
        }

        continue;
      }

      const originalRefund = redemption.sale.refunds[0];
      if (originalRefund && originalRefund.refundedAt <= now) {
        refundedRedemptions++;
        refundedDiscounts += discount;
        continue;
      }

      for (const target of targets) {
        target.redemptions++;
        target.discounts += discount;
      }

      const allocation = reconcileRedemption(redemption);

      if (!allocation) {
        for (const target of targets) {
          target.unreconciledRedemptions++;
          target.unreconciledDiscounts += discount;
        }

        if (exceptions.length < 20) {
          exceptions.push({
            saleId: redemption.saleId,
            redemptionId: redemption.id,
            discount,

            reason: "Atribución o conciliación financiera incompleta",
          });
        }

        continue;
      }

      if (
        redemption.reward.protectTechnicianCommissions &&
        redemption.sale.commissions.length > 1
      ) {
        unquantifiedProtectedRedemptions++;
      }

      for (const target of targets) {
        addAllocation(target, discount, allocation);
      }
    }

    if (redemptions.length < batchSize) {
      break;
    }

    lastId = redemptions[redemptions.length - 1].id;
  }

  const reconciliationRate =
    totals.discounts > 0
      ? (totals.reconciledDiscounts / totals.discounts) * 100
      : null;

  const averageDiscount =
    totals.redemptions > 0
      ? Math.round(totals.discounts / totals.redemptions)
      : null;

  return {
    totals,
    byType,
    exceptions,
    reversedRedemptions,
    reversedDiscounts,
    refundedRedemptions,
    refundedDiscounts,
    unquantifiedProtectedRedemptions,
    reconciliationRate,
    averageDiscount,
  };
}

export type OwnerRewardsFinancials = Awaited<
  ReturnType<typeof loadOwnerRewardsFinancials>
>;
