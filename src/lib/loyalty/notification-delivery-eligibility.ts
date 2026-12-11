import type {
  Prisma,
  LoyaltyNotification,
  LoyaltyProgram,
} from "@/generated/prisma/client";
import { loadLoyaltyMemberByCustomerId } from "./member-repository";
import { resolveLoyaltyNotificationChannels } from "./notification-policy";
import { loadLoyaltyMemberBalance } from "./member-balance";
import { isLoyaltyWhatsAppTemplateType } from "./notification-delivery-config";
import {
  getLoyaltyReminderEventKey,
  isLoyaltyReminderDue,
} from "./notification-reminder-timing";
import type { LoyaltyNotificationCancellationReason } from "./notification-cancellation";
import type { LoyaltyProgramConfig } from "./types";
import type { LoyaltyWaiaTemplateInput } from "./notification-waia-templates";

type DeliveryEligibilityInput = {
  program: LoyaltyProgramConfig;
  notification: LoyaltyNotification;
  now: Date;
};

type DeliveryEligibilityResult =
  | {
      eligible: true;
      recipientPhone: string;
      templateInput: LoyaltyWaiaTemplateInput;
    }
  | {
      eligible: false;
      reason: LoyaltyNotificationCancellationReason;
    };

function reject(
  reason: LoyaltyNotificationCancellationReason,
): DeliveryEligibilityResult {
  return {
    eligible: false,
    reason,
  };
}

// The caller must hold the shared program lock.
//
// Membership identity is revalidated under
// the existing membership transaction lock.
//
// This service does not send external messages
// or modify notification records.

export async function verifyLoyaltyNotificationDelivery(
  tx: Prisma.TransactionClient,
  input: DeliveryEligibilityInput,
): Promise<DeliveryEligibilityResult> {
  const { program, notification, now } = input;

  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_INVALID_DELIVERY_TIMESTAMP");
  }

  if (program.status !== "ACTIVE") {
    return reject("PROGRAM_INACTIVE");
  }

  if (
    notification.channel !== "WHATSAPP" ||
    !program.whatsappNotificationsEnabled ||
    !isLoyaltyWhatsAppTemplateType(notification.type)
  ) {
    return reject("CHANNEL_DISABLED");
  }

  const identity = await tx.loyaltyMember.findUnique({
    where: {
      id: notification.memberId,
    },

    select: {
      customerId: true,
    },
  });

  if (!identity) {
    return reject("MEMBERSHIP_UNAVAILABLE");
  }

  const membership = await loadLoyaltyMemberByCustomerId(
    tx,
    identity.customerId,
    now,
  );

  if (!membership.success) {
    return reject("MEMBERSHIP_UNAVAILABLE");
  }

  const { member, customerPhone } = membership.data;

  if (
    member.id !== notification.memberId ||
    notification.recipientPhone !== customerPhone ||
    notification.recipientPhone !== member.verifiedPhone
  ) {
    return reject("RECIPIENT_IDENTITY_CHANGED");
  }

  if (
    !member.whatsappConsent ||
    !member.whatsappConsentUpdatedAt ||
    member.whatsappConsentUpdatedAt > now
  ) {
    return reject("CUSTOMER_CONSENT_WITHDRAWN");
  }

  const recipients = resolveLoyaltyNotificationChannels({
    program,
    member,
    type: notification.type,
    now,
  });

  const whatsapp = recipients.find((item) => item.channel === "WHATSAPP");

  if (!whatsapp || whatsapp.recipientPhone !== customerPhone) {
    return reject("CHANNEL_DISABLED");
  }

  // Welcome messages do not require loading
  // the complete financial benefit balance.

  if (notification.type === "WELCOME") {
    return {
      eligible: true,
      recipientPhone: customerPhone,
      templateInput: {
        type: "WELCOME",
      },
    };
  }

  const balance = await loadLoyaltyMemberBalance(tx, {
    program,
    member,
    now,
  });

  if (!balance.canViewCard) {
    return reject("MEMBERSHIP_UNAVAILABLE");
  }

  if (balance.requiresOwnerReview) {
    return reject("REQUIRES_OWNER_REVIEW");
  }

  if (
    notification.type === "REWARD_UNLOCKED" ||
    notification.type === "REWARD_EXPIRING_7_DAYS" ||
    notification.type === "BIRTHDAY_REWARD"
  ) {
    const reward = balance.rewards.find(
      (item) => item.id === notification.rewardId,
    );

    if (!reward || reward.status !== "AVAILABLE" || reward.expiresAt <= now) {
      return reject("REWARD_UNAVAILABLE");
    }

    if (notification.type === "REWARD_EXPIRING_7_DAYS") {
      const eventKey = getLoyaltyReminderEventKey({
        type: notification.type,
        rewardId: reward.id,
        expiresAt: reward.expiresAt,
      });

      const expectedKey =
        `loyalty-notification:${member.id}:` +
        `${notification.type}:WHATSAPP:` +
        eventKey;

      if (notification.idempotencyKey !== expectedKey) {
        return reject("REWARD_EXPIRATION_CHANGED");
      }

      if (
        !isLoyaltyReminderDue({
          type: notification.type,
          expiresAt: reward.expiresAt,
          now,
        })
      ) {
        return reject("REMINDER_WINDOW_PASSED");
      }
    }

    if (notification.type === "BIRTHDAY_REWARD" && reward.type !== "BIRTHDAY") {
      return reject("REWARD_UNAVAILABLE");
    }

    // Use the immutable terms of the issued reward.
    const rewardTerms = {
      discountPercent: reward.discountPercent,
      maximumDiscount: reward.maximumDiscount,
      minimumPurchase: reward.minimumPurchase,
      expiresAt: reward.expiresAt,
    };

    if (notification.type === "BIRTHDAY_REWARD") {
      const customer = await tx.customer.findUnique({
        where: { id: member.customerId },
        select: { name: true },
      });
      const firstName = customer?.name.trim().split(/\s+/)[0];

      if (!firstName || !/^\p{L}[\p{L}\p{M}'’-]{0,59}$/u.test(firstName)) {
        return reject("BIRTHDAY_FIRST_NAME_UNAVAILABLE");
      }

      return {
        eligible: true,
        recipientPhone: customerPhone,
        templateInput: {
          type: "BIRTHDAY_REWARD",
          firstName,
          reward: rewardTerms,
        },
      };
    }

    return {
      eligible: true,
      recipientPhone: customerPhone,
      templateInput:
        notification.type === "REWARD_UNLOCKED"
          ? {
              type: "REWARD_UNLOCKED",
              reward: {
                ...rewardTerms,
                requiredStamps: reward.requiredStamps,
              },
            }
          : {
              type: "REWARD_EXPIRING_7_DAYS",
              reward: rewardTerms,
            },
    };
  }

  if (notification.type === "STAMPS_EXPIRING_30_DAYS") {
    const { availableStamps, stampExpirationAt } = balance.progress;

    if (
      availableStamps <= 0 ||
      stampExpirationAt === null ||
      !balance.canEarnStamps ||
      balance.milestoneIssuancePending
    ) {
      return reject("STAMP_BALANCE_UNAVAILABLE");
    }

    const eventKey = getLoyaltyReminderEventKey({
      type: notification.type,
      expiresAt: stampExpirationAt,
    });

    const expectedKey =
      `loyalty-notification:${member.id}:` +
      `${notification.type}:WHATSAPP:` +
      eventKey;

    if (notification.idempotencyKey !== expectedKey) {
      return reject("STAMP_EXPIRATION_CHANGED");
    }

    if (
      !isLoyaltyReminderDue({
        type: notification.type,
        expiresAt: stampExpirationAt,
        now,
      })
    ) {
      return reject("REMINDER_WINDOW_PASSED");
    }

    return {
      eligible: true,
      recipientPhone: customerPhone,
      templateInput: {
        type: "STAMPS_EXPIRING_30_DAYS",
        expiresAt: stampExpirationAt,
      },
    };
  }

  return reject("CHANNEL_DISABLED");
}
