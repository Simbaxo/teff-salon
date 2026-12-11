import type {
  LoyaltyNotificationType,
  LoyaltyNotificationChannel,
} from "@/generated/prisma/client";

import type { LoyaltyProgramConfig, LoyaltyMemberRecord } from "./types";

import { isLoyaltyBirthdayWhatsAppEnabled } from "./birthday";
import { normalizeLoyaltyPhone } from "./identity-lock";

import { canPerformLoyaltyOperation } from "./program-permissions";

type NotificationPolicy = {
  digitalCard: boolean;
  whatsapp: boolean;
};

export const LOYALTY_NOTIFICATION_POLICIES = {
  WELCOME: {
    digitalCard: true,
    whatsapp: true,
  },

  STAMP_EARNED: {
    digitalCard: true,
    whatsapp: false,
  },

  BIRTHDAY_REWARD: {
    digitalCard: false,
    whatsapp: true,
  },

  REWARD_UNLOCKED: {
    digitalCard: true,
    whatsapp: true,
  },

  REWARD_EXPIRING_7_DAYS: {
    digitalCard: true,
    whatsapp: true,
  },

  REWARD_EXPIRING_1_DAY: {
    digitalCard: true,
    whatsapp: false,
  },

  STAMPS_EXPIRING_30_DAYS: {
    digitalCard: true,
    whatsapp: true,
  },
} as const satisfies Record<LoyaltyNotificationType, NotificationPolicy>;

export type LoyaltyNotificationRecipient = {
  channel: LoyaltyNotificationChannel;
  recipientPhone: string | null;
};

type NotificationPolicyInput = {
  program: LoyaltyProgramConfig;
  member: LoyaltyMemberRecord;
  type: LoyaltyNotificationType;
  now: Date;
};

export function resolveLoyaltyNotificationChannels(
  input: NotificationPolicyInput,
): LoyaltyNotificationRecipient[] {
  const { program, member, type, now } = input;

  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_INVALID_NOTIFICATION_TIMESTAMP");
  }

  if (
    !Object.prototype.hasOwnProperty.call(LOYALTY_NOTIFICATION_POLICIES, type)
  ) {
    throw new Error("LOYALTY_INVALID_NOTIFICATION_TYPE");
  }

  // No new notifications while the program
  // is in DRAFT or PAUSED mode.

  if (!canPerformLoyaltyOperation(program.status, "SEND_NOTIFICATION")) {
    return [];
  }

  if (member.status !== "ACTIVE") {
    return [];
  }

  // Notifications belong only to verified
  // members with recorded program consent.

  if (
    !member.verifiedPhone ||
    !member.phoneVerifiedAt ||
    !member.termsAcceptedAt ||
    !member.termsVersion ||
    !member.privacyPolicyAcceptedAt ||
    !member.privacyPolicyVersion
  ) {
    return [];
  }

  if (
    member.enrolledAt > now ||
    member.phoneVerifiedAt > now ||
    member.termsAcceptedAt > now ||
    member.privacyPolicyAcceptedAt > now
  ) {
    return [];
  }

  const policy = LOYALTY_NOTIFICATION_POLICIES[type];

  const recipients: LoyaltyNotificationRecipient[] = [];

  if (policy.digitalCard && program.digitalNotificationsEnabled) {
    recipients.push({
      channel: "DIGITAL_CARD",
      recipientPhone: null,
    });
  }

  const verifiedPhone = normalizeLoyaltyPhone(member.verifiedPhone);

  if (
    policy.whatsapp &&
    (type !== "BIRTHDAY_REWARD" || isLoyaltyBirthdayWhatsAppEnabled()) &&
    program.whatsappNotificationsEnabled &&
    member.whatsappConsent === true &&
    member.whatsappConsentUpdatedAt !== null &&
    member.whatsappConsentUpdatedAt <= now &&
    verifiedPhone !== null &&
    verifiedPhone === member.verifiedPhone
  ) {
    recipients.push({
      channel: "WHATSAPP",
      recipientPhone: verifiedPhone,
    });
  }

  return recipients;
}
