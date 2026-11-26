import type { Prisma, LoyaltyReward } from "@/generated/prisma/client";

import { loadLoyaltyHistoricalReviewRestrictions } from "./historical-review-restrictions";

export async function hasRestrictedMilestoneHistory(
  tx: Prisma.TransactionClient,
  reward: LoyaltyReward,
  restrictedStampIds: readonly number[] = [],
): Promise<boolean> {
  if (reward.type !== "VISIT_MILESTONE") {
    return false;
  }

  const stamps = await tx.loyaltyStamp.findMany({
    where: {
      rewardId: reward.id,
    },

    orderBy: {
      id: "asc",
    },
  });

  if (stamps.length !== reward.requiredStamps || stamps.length === 0) {
    return true;
  }

  const seenIds = new Set<number>();

  const seenDates = new Set<string>();

  const saleIds: number[] = [];

  for (const stamp of stamps) {
    if (
      !Number.isSafeInteger(stamp.id) ||
      stamp.id <= 0 ||
      stamp.memberId !== reward.memberId ||
      stamp.rewardId !== reward.id ||
      stamp.status !== "CONSUMED" ||
      stamp.consumedAt === null ||
      stamp.reversedAt !== null ||
      stamp.expiredAt !== null ||
      seenIds.has(stamp.id) ||
      seenDates.has(stamp.visitDate) ||
      restrictedStampIds.includes(stamp.id)
    ) {
      return true;
    }

    seenIds.add(stamp.id);
    seenDates.add(stamp.visitDate);

    if (stamp.saleId === null) {
      // Manual stamps require their own
      // administrative verification workflow.
      return true;
    }

    const visit = await tx.loyaltyQualifyingVisit.findUnique({
      where: {
        memberId_saleId: {
          memberId: reward.memberId,
          saleId: stamp.saleId,
        },
      },
    });

    if (
      !visit ||
      visit.memberId !== reward.memberId ||
      visit.saleId !== stamp.saleId ||
      visit.status !== "QUALIFIED" ||
      !visit.stampAwarded ||
      visit.reversedAt !== null ||
      visit.reversalReason !== null ||
      visit.source !== stamp.source ||
      visit.visitDate !== stamp.visitDate ||
      visit.qualifyingAmount !== stamp.qualifyingAmount ||
      visit.minimumQualifyingPurchase !== stamp.minimumQualifyingPurchase ||
      visit.programVersion !== stamp.programVersion ||
      visit.visitedAt.getTime() !== stamp.earnedAt.getTime()
    ) {
      return true;
    }

    saleIds.push(stamp.saleId);
  }

  const originalIds = [...seenIds].sort((a, b) => a - b);

  const expectedKey = `loyalty-milestone:${reward.memberId}:${originalIds.join("-")}`;

  if (reward.idempotencyKey !== expectedKey) {
    return true;
  }

  const restrictions = await loadLoyaltyHistoricalReviewRestrictions(tx, {
    saleIds,
  });

  return restrictions.requiresOwnerReview;
}
