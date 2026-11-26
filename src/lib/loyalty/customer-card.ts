import type { Prisma, LoyaltyAuditAction } from "@/generated/prisma/client";

import { loadLoyaltyCustomerSession } from "./session-service";
import { loadLoyaltyMemberBalance } from "./member-balance";

// Only expose customer-facing loyalty activity.
// Never expose internal audit descriptions,
// administrative reasons or authentication records.

const activityLabels: Partial<Record<LoyaltyAuditAction, string>> = {
  MEMBER_ENROLLED: "Inscripción en TEFF Rewards",
  STAMP_EARNED: "Nuevo sello acumulado",
  STAMP_EXPIRED: "Sello vencido",
  STAMP_REVERSED: "Sello ajustado",
  STAMP_RECOVERED: "Sello recuperado",
  REWARD_ISSUED: "Nueva recompensa desbloqueada",
  REWARD_REDEEMED: "Recompensa utilizada",
  REWARD_EXPIRED: "Recompensa vencida",
  REWARD_REVOKED: "Recompensa ajustada",
  REWARD_RESTORED: "Recompensa recuperada",
  REDEMPTION_REVERSED: "Redención corregida",
};

const activityActions = Object.keys(activityLabels) as LoyaltyAuditAction[];

export async function loadLoyaltyCustomerCard(
  tx: Prisma.TransactionClient,
  token: string | null | undefined,
  now: Date = new Date(),
) {
  // Authenticate the customer using their own
  // Rewards session, not a submitted member ID.

  const session = await loadLoyaltyCustomerSession(tx, token, now);

  if (!session) {
    return null;
  }

  const { program, member, customerId } = session;

  const customer = await tx.customer.findUnique({
    where: {
      id: customerId,
    },
    select: {
      name: true,
    },
  });

  if (!customer) {
    return null;
  }

  // Reuse the authoritative balance engine.

  const balance = await loadLoyaltyMemberBalance(tx, {
    program,
    member,
    now,
  });

  if (!balance.canViewCard) {
    return null;
  }

  // Load recent customer-facing activity only.

  const activity = await tx.loyaltyAuditLog.findMany({
    where: {
      memberId: member.id,
      action: {
        in: activityActions,
      },
      createdAt: {
        lte: now,
      },
    },
    select: {
      id: true,
      action: true,
      createdAt: true,
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 15,
  });

  // Explicitly construct the public card response.
  // Never return complete database records.

  return {
    customer: {
      firstName: customer.name.trim().split(/\s+/)[0] || "Cliente",

      enrolledAt: member.enrolledAt,
    },

    program: {
      name: program.name,
      status: balance.programStatus,

      minimumQualifyingPurchase: balance.minimumQualifyingPurchase,

      nextRewardDiscountPercent: balance.nextRewardDiscountPercent,

      nextRewardMaximumDiscount: balance.nextRewardMaximumDiscount,

      nextRewardMinimumPurchase: balance.nextRewardMinimumPurchase,

      stampInactivityDays: program.stampInactivityDays,

      maximumStampsPerDay: program.maximumStampsPerDay,

      maximumRedemptionsPerDay: program.maximumRedemptionsPerDay,
    },

    progress: {
      availableStamps: balance.progress.availableStamps,

      requiredStamps: balance.progress.requiredStamps,

      remainingStamps: balance.progress.remainingStamps,

      progressPercent: balance.progress.progressPercent,

      availableRewards: balance.progress.availableRewards,

      lastQualifyingVisitAt: balance.progress.lastQualifyingVisitAt,

      stampExpirationAt: balance.progress.stampExpirationAt,
    },

    rewards: balance.rewards.map((reward) => ({
      id: reward.id,
      type: reward.type,

      discountPercent: reward.discountPercent,
      maximumDiscount: reward.maximumDiscount,
      minimumPurchase: reward.minimumPurchase,

      earnedAt: reward.earnedAt,
      expiresAt: reward.expiresAt,

      status: reward.status,
    })),

    permissions: {
      canEarnStamps: balance.canEarnStamps,

      canRedeemRewards: balance.canRedeemRewards,

      dailyRedemptionLimitReached: balance.dailyRedemptionLimitReached,

      milestoneIssuancePending: balance.milestoneIssuancePending,

      requiresOwnerReview: balance.requiresOwnerReview,
    },

    preferences: {
      whatsappConsent: member.whatsappConsent,
    },

    activity: activity.map((event) => ({
      id: event.id,
      type: event.action,
      title: activityLabels[event.action] ?? "Actividad de TEFF Rewards",
      date: event.createdAt,
    })),

    calculatedAt: balance.calculatedAt,
  };
}

export type LoyaltyCustomerCard = NonNullable<
  Awaited<ReturnType<typeof loadLoyaltyCustomerCard>>
>;
