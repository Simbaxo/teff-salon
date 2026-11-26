import type { Prisma } from "@/generated/prisma/client";

import type { LoyaltyProgramConfig, LoyaltyMemberRecord } from "./types";

import type { LoyaltyReminderCandidate } from "./notification-reminder-candidates";

import { loadLoyaltyMemberByCustomerId } from "./member-repository";

import { loadLoyaltyMemberBalance } from "./member-balance";

import { resolveLoyaltyNotificationChannels } from "./notification-policy";

import {
  buildLoyaltyNotificationTemplate,
  type LoyaltyNotificationTemplate,
} from "./notification-templates";

import {
  isLoyaltyReminderDue,
  getLoyaltyReminderEventKey,
} from "./notification-reminder-timing";

type ReminderEligibilityInput = {
  program: LoyaltyProgramConfig;
  candidate: LoyaltyReminderCandidate;
  now: Date;
};

type EligibleReminder = {
  member: LoyaltyMemberRecord;
  template: LoyaltyNotificationTemplate;
  eventKey: string;
  rewardId: number | null;
};

type ReminderEligibilityResult =
  | {
      eligible: true;
      data: EligibleReminder;
    }
  | {
      eligible: false;
      reason: string;
    };

function reject(reason: string): ReminderEligibilityResult {
  return {
    eligible: false,
    reason,
  };
}

// The caller must hold the shared program lock.
//
// This service acquires the membership lock
// through the existing membership repository.
//
// No notifications or financial records are
// modified during eligibility verification.

export async function verifyLoyaltyReminderEligibility(
  tx: Prisma.TransactionClient,
  input: ReminderEligibilityInput,
): Promise<ReminderEligibilityResult> {
  const { program, candidate, now } = input;

  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_INVALID_REMINDER_TIMESTAMP");
  }

  if (program.status !== "ACTIVE") {
    return reject("PROGRAM_INACTIVE");
  }

  const membership = await loadLoyaltyMemberByCustomerId(
    tx,
    candidate.customerId,
    now,
  );

  if (!membership.success) {
    return reject(membership.reason);
  }

  const { member } = membership.data;

  if (member.id !== candidate.memberId) {
    return reject("MEMBERSHIP_CHANGED");
  }

  const recipients = resolveLoyaltyNotificationChannels({
    program,
    member,
    type: candidate.type,
    now,
  });

  if (recipients.length === 0) {
    return reject("NO_ELIGIBLE_CHANNELS");
  }

  // Reuse the authoritative customer balance.

  const balance = await loadLoyaltyMemberBalance(tx, {
    program,
    member,
    now,
  });

  if (!balance.canViewCard) {
    return reject("MEMBERSHIP_UNAVAILABLE");
  }

  // Avoid promotional reminders while the
  // membership has unresolved benefit disputes.

  if (balance.requiresOwnerReview) {
    return reject("REQUIRES_OWNER_REVIEW");
  }

  if (
    candidate.type === "REWARD_EXPIRING_7_DAYS" ||
    candidate.type === "REWARD_EXPIRING_1_DAY"
  ) {
    if (candidate.rewardId === null) {
      throw new Error("LOYALTY_REMINDER_REWARD_REQUIRED");
    }

    const reward = balance.rewards.find(
      (item) => item.id === candidate.rewardId,
    );

    if (!reward || reward.status !== "AVAILABLE") {
      return reject("REWARD_UNAVAILABLE");
    }

    if (
      !isLoyaltyReminderDue({
        type: candidate.type,
        expiresAt: reward.expiresAt,
        now,
      })
    ) {
      return reject("REMINDER_NOT_DUE");
    }

    return {
      eligible: true,

      data: {
        member,

        rewardId: reward.id,

        eventKey: getLoyaltyReminderEventKey({
          type: candidate.type,
          rewardId: reward.id,
          expiresAt: reward.expiresAt,
        }),

        template: buildLoyaltyNotificationTemplate({
          type: candidate.type,

          reward: {
            discountPercent: reward.discountPercent,

            maximumDiscount: reward.maximumDiscount,

            minimumPurchase: reward.minimumPurchase,

            expiresAt: reward.expiresAt,
          },
        }),
      },
    };
  }

  if (
    candidate.type !== "STAMPS_EXPIRING_30_DAYS" ||
    candidate.rewardId !== null
  ) {
    throw new Error("LOYALTY_INVALID_STAMP_REMINDER");
  }

  const { availableStamps, stampExpirationAt } = balance.progress;

  if (
    availableStamps <= 0 ||
    stampExpirationAt === null ||
    !balance.canEarnStamps
  ) {
    return reject("STAMPS_UNAVAILABLE");
  }

  if (balance.milestoneIssuancePending) {
    return reject("MILESTONE_PENDING");
  }

  if (
    !isLoyaltyReminderDue({
      type: candidate.type,
      expiresAt: stampExpirationAt,
      now,
    })
  ) {
    return reject("REMINDER_NOT_DUE");
  }

  return {
    eligible: true,

    data: {
      member,

      rewardId: null,

      eventKey: getLoyaltyReminderEventKey({
        type: candidate.type,
        expiresAt: stampExpirationAt,
      }),

      template: buildLoyaltyNotificationTemplate({
        type: candidate.type,
        availableStamps,
        expiresAt: stampExpirationAt,
      }),
    },
  };
}
