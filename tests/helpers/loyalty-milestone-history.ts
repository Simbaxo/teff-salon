import type {
  LoyaltyReward,
  LoyaltyStamp,
  LoyaltyQualifyingVisit,
} from "../../src/generated/prisma/client";

export function createMilestoneHistoryFixtures(rewards: LoyaltyReward[]): {
  stamps: LoyaltyStamp[];
  visits: LoyaltyQualifyingVisit[];
} {
  const stamps: LoyaltyStamp[] = [];
  const visits: LoyaltyQualifyingVisit[] = [];

  const usedIds = new Set<number>();

  for (const reward of rewards) {
    if (reward.type !== "VISIT_MILESTONE") {
      continue;
    }

    const prefix = `loyalty-milestone:${reward.memberId}:`;

    if (!reward.idempotencyKey.startsWith(prefix)) {
      throw new Error("Invalid milestone fixture identifier");
    }

    const ids = reward.idempotencyKey
      .slice(prefix.length)
      .split("-")
      .map(Number);

    if (
      ids.length !== reward.requiredStamps ||
      ids.some((id) => !Number.isSafeInteger(id) || id <= 0) ||
      new Set(ids).size !== ids.length
    ) {
      throw new Error("Invalid milestone fixture stamp set");
    }

    for (const [index, id] of ids.entries()) {
      if (usedIds.has(id)) {
        throw new Error(`Duplicate milestone fixture stamp: ${id}`);
      }

      usedIds.add(id);

      const visitedAt = new Date(
        reward.earnedAt.getTime() - (ids.length - index) * 86_400_000,
      );

      const visitDate = visitedAt.toISOString().slice(0, 10);

      const saleId = 10000 + id;

      stamps.push({
        id,

        memberId: reward.memberId,
        saleId,
        rewardId: reward.id,

        status: "CONSUMED",
        source: "CHECKOUT",

        visitDate,

        qualifyingAmount: 100000,
        minimumQualifyingPurchase: 60000,

        programVersion: reward.programVersion,

        earnedAt: visitedAt,
        issuedAt: visitedAt,
        consumedAt: reward.issuedAt,

        expiredAt: null,
        reversedAt: null,
        reason: null,

        idempotencyKey: `loyalty-stamp:${reward.memberId}:${saleId}`,

        createdAt: visitedAt,
        updatedAt: reward.issuedAt,
      });

      visits.push({
        id,

        memberId: reward.memberId,
        saleId,

        status: "QUALIFIED",
        source: "CHECKOUT",

        visitDate,

        qualifyingAmount: 100000,
        minimumQualifyingPurchase: 60000,

        programVersion: reward.programVersion,

        visitedAt,
        qualifiedAt: visitedAt,

        stampAwarded: true,

        reversedAt: null,
        reversalReason: null,

        idempotencyKey: `loyalty-visit:${reward.memberId}:${saleId}`,

        createdAt: visitedAt,
        updatedAt: visitedAt,
      });
    }
  }

  return {
    stamps,
    visits,
  };
}
