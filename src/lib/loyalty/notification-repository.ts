import type {
  Prisma,
  LoyaltyNotificationType,
} from "@/generated/prisma/client";

import type { LoyaltyProgramConfig, LoyaltyMemberRecord } from "./types";

import { resolveLoyaltyNotificationChannels } from "./notification-policy";

import type { LoyaltyNotificationTemplate } from "./notification-templates";

type CreateNotificationInput = {
  program: LoyaltyProgramConfig;
  member: LoyaltyMemberRecord;

  template: LoyaltyNotificationTemplate;

  eventKey: string;

  rewardId?: number | null;
  stampId?: number | null;

  scheduledFor?: Date;

  now: Date;
};

const MAX_DATABASE_INTEGER = 2_147_483_647;

function isValidId(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER
  );
}

function isValidDate(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime());
}

const rewardNotificationTypes = new Set<LoyaltyNotificationType>([
  "REWARD_UNLOCKED",
  "BIRTHDAY_REWARD",
  "REWARD_EXPIRING_7_DAYS",
  "REWARD_EXPIRING_1_DAY",
]);

const allowedActionUrls = new Set([
  "https://teffbeauty.com/rewards",
  "https://teffbeauty.com/book",
]);

// Create notification records using the caller's
// existing protected transaction.
//
// Never send external messages from this service.
//
// The caller must hold the appropriate program
// and membership transaction locks.

export async function createLoyaltyNotifications(
  tx: Prisma.TransactionClient,
  input: CreateNotificationInput,
) {
  const { program, member, template, eventKey, now } = input;

  const rewardId = input.rewardId ?? null;
  const stampId = input.stampId ?? null;

  const scheduledFor = input.scheduledFor ?? now;

  if (!isValidId(member.id) || !isValidId(member.customerId)) {
    throw new Error("LOYALTY_INVALID_NOTIFICATION_MEMBER");
  }

  if (!isValidDate(now) || !isValidDate(scheduledFor)) {
    throw new Error("LOYALTY_INVALID_NOTIFICATION_SCHEDULE");
  }

  if (
    typeof eventKey !== "string" ||
    !/^[a-zA-Z0-9:_-]{1,120}$/.test(eventKey)
  ) {
    throw new Error("LOYALTY_INVALID_NOTIFICATION_EVENT_KEY");
  }

  if (
    typeof template.title !== "string" ||
    template.title.trim().length === 0 ||
    template.title.length > 200 ||
    typeof template.message !== "string" ||
    template.message.trim().length === 0 ||
    template.message.length > 2000 ||
    !allowedActionUrls.has(template.actionUrl)
  ) {
    throw new Error("LOYALTY_INVALID_NOTIFICATION_CONTENT");
  }

  if (rewardId !== null && !isValidId(rewardId)) {
    throw new Error("LOYALTY_INVALID_NOTIFICATION_REWARD");
  }

  if (stampId !== null && !isValidId(stampId)) {
    throw new Error("LOYALTY_INVALID_NOTIFICATION_STAMP");
  }

  // Require the correct event references.

  if (rewardNotificationTypes.has(template.type) !== (rewardId !== null)) {
    throw new Error("LOYALTY_NOTIFICATION_REWARD_REFERENCE_MISMATCH");
  }

  if ((template.type === "STAMP_EARNED") !== (stampId !== null)) {
    throw new Error("LOYALTY_NOTIFICATION_STAMP_REFERENCE_MISMATCH");
  }

  const recipients = resolveLoyaltyNotificationChannels({
    program,
    member,
    type: template.type,
    now,
  });

  const result = {
    createdCount: 0,
    duplicateCount: 0,
    digitalCardCount: 0,
    whatsappCount: 0,
  };

  // Disabled channels require no database writes.

  if (recipients.length === 0) {
    return result;
  }

  // Verify current phone ownership before
  // queuing WhatsApp notifications.

  if (recipients.some((recipient) => recipient.channel === "WHATSAPP")) {
    const customer = await tx.customer.findUnique({
      where: {
        id: member.customerId,
      },

      select: {
        phone: true,
      },
    });

    if (!customer || customer.phone !== member.verifiedPhone) {
      throw new Error("LOYALTY_NOTIFICATION_IDENTITY_MISMATCH");
    }
  }

  for (const recipient of recipients) {
    const idempotencyKey =
      `loyalty-notification:${member.id}:` +
      `${template.type}:${recipient.channel}:` +
      eventKey;

    const existing = await tx.loyaltyNotification.findUnique({
      where: {
        idempotencyKey,
      },

      select: {
        id: true,
        memberId: true,
        type: true,
        channel: true,
        rewardId: true,
        stampId: true,
      },
    });

    if (existing) {
      if (
        existing.memberId !== member.id ||
        existing.type !== template.type ||
        existing.channel !== recipient.channel ||
        existing.rewardId !== rewardId ||
        existing.stampId !== stampId
      ) {
        throw new Error("LOYALTY_NOTIFICATION_IDEMPOTENCY_CONFLICT");
      }

      // Preserve the original notification.
      // Never resend or reactivate it here.

      result.duplicateCount += 1;
      continue;
    }

    const immediatelyAvailable =
      recipient.channel === "DIGITAL_CARD" && scheduledFor <= now;

    await tx.loyaltyNotification.create({
      data: {
        memberId: member.id,
        rewardId,
        stampId,

        type: template.type,
        channel: recipient.channel,

        status: immediatelyAvailable ? "DELIVERED" : "PENDING",

        title: template.title,
        message: template.message,
        actionUrl: template.actionUrl,

        recipientPhone: recipient.recipientPhone,

        idempotencyKey,

        scheduledFor,

        attempts: 0,
        maxAttempts: 3,

        sentAt: immediatelyAvailable ? now : null,

        deliveredAt: immediatelyAvailable ? now : null,
      },
    });

    result.createdCount += 1;

    if (recipient.channel === "DIGITAL_CARD") {
      result.digitalCardCount += 1;
    } else {
      result.whatsappCount += 1;
    }
  }

  return result;
}
