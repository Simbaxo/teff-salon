import type { Prisma } from "@/generated/prisma/client";
import { loadLoyaltyMemberActivity } from "./member-activity";
import { isLoyaltyBirthdayCampaignEnabled } from "./birthday";
import { isLoyaltyReferralCampaignEnabled } from "./referral-code";

import { getAppointmentWhatsappPreference } from "./appointment-whatsapp-preference";
import { loadLoyaltyCustomerSession } from "./session-service";
import { loadLoyaltyMemberBalance } from "./member-balance";
import { countUnreadLoyaltyNotifications } from "./customer-notifications";

// Only expose customer-facing loyalty activity.
// Never expose internal audit descriptions,
// administrative reasons or authentication records.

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

  const activity = await loadLoyaltyMemberActivity(tx, member.id, now);

  const unreadNotifications = await countUnreadLoyaltyNotifications(
    tx,
    member.id,
    now,
  );

  const birthday = isLoyaltyBirthdayCampaignEnabled()
    ? await tx.loyaltyMemberBirthday.findUnique({
        where: { memberId: member.id },
        select: { monthDay: true },
      })
    : undefined;

  // Explicitly construct the public card response.
  // Never return complete database records.

  return {
    referralsAvailable:
      program.status === "ACTIVE" &&
      !program.referralCampaignPaused &&
      isLoyaltyReferralCampaignEnabled(),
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
      birthdayMonthDay:
        birthday === undefined ? undefined : (birthday?.monthDay ?? null),
      appointmentWhatsappConsent:
        getAppointmentWhatsappPreference(member) === true,
    },

    activity,

    notifications: {
      unreadCount: unreadNotifications,
    },

    calculatedAt: balance.calculatedAt,
  };
}

export type LoyaltyCustomerCard = NonNullable<
  Awaited<ReturnType<typeof loadLoyaltyCustomerCard>>
>;
