import type { LoyaltyNotificationType } from "@/generated/prisma/client";

import { calculateLoyaltyReminderTime, getLoyaltyLocalDate } from "./dates";

export const LOYALTY_REMINDER_DAYS = {
  REWARD_EXPIRING_7_DAYS: 7,
  REWARD_EXPIRING_1_DAY: 1,
  STAMPS_EXPIRING_30_DAYS: 30,
} as const satisfies Partial<Record<LoyaltyNotificationType, number>>;

export type LoyaltyReminderType = keyof typeof LOYALTY_REMINDER_DAYS;

// Allow missed reminders to recover without overlapping
// the seven-day and one-day reward notification windows.
const LOYALTY_REMINDER_MIN_DAYS = {
  REWARD_EXPIRING_7_DAYS: 2,
  REWARD_EXPIRING_1_DAY: 1,
  STAMPS_EXPIRING_30_DAYS: 1,
} as const satisfies Record<LoyaltyReminderType, number>;

const DAY_MS = 86_400_000;

function validateDate(value: Date) {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new Error("LOYALTY_INVALID_REMINDER_TIMESTAMP");
  }
}

export function getLoyaltyReminderWindow(type: LoyaltyReminderType, now: Date) {
  validateDate(now);

  const days = LOYALTY_REMINDER_DAYS[type];
  const minimumDays = LOYALTY_REMINDER_MIN_DAYS[type];

  if (
    !Number.isSafeInteger(days) ||
    !Number.isSafeInteger(minimumDays) ||
    minimumDays <= 0 ||
    minimumDays > days
  ) {
    throw new Error("LOYALTY_INVALID_REMINDER_TYPE");
  }

  const today = getLoyaltyLocalDate(now);

  // Colombia operates at UTC-5 year-round.
  const dayStart = new Date(`${today}T00:00:00-05:00`);

  return {
    startsAt: new Date(dayStart.getTime() + minimumDays * DAY_MS),

    endsBefore: new Date(dayStart.getTime() + (days + 1) * DAY_MS),
  };
}

export function isLoyaltyReminderDue(input: {
  type: LoyaltyReminderType;
  expiresAt: Date;
  now: Date;
}): boolean {
  const { type, expiresAt, now } = input;

  validateDate(expiresAt);
  validateDate(now);

  if (expiresAt <= now) {
    return false;
  }

  const window = getLoyaltyReminderWindow(type, now);

  return expiresAt >= window.startsAt && expiresAt < window.endsBefore;
}

export function getLoyaltyReminderEventKey(
  input:
    | {
        type: "REWARD_EXPIRING_7_DAYS" | "REWARD_EXPIRING_1_DAY";

        rewardId: number;
        expiresAt: Date;
      }
    | {
        type: "STAMPS_EXPIRING_30_DAYS";

        expiresAt: Date;
      },
): string {
  validateDate(input.expiresAt);

  const reminderAt = calculateLoyaltyReminderTime(
    input.expiresAt,
    LOYALTY_REMINDER_DAYS[input.type],
  );

  const timestamp = reminderAt.getTime();

  if (input.type === "STAMPS_EXPIRING_30_DAYS") {
    return `stamp-expiration:${timestamp}`;
  }

  if (
    !Number.isSafeInteger(input.rewardId) ||
    input.rewardId <= 0 ||
    input.rewardId > 2_147_483_647
  ) {
    throw new Error("LOYALTY_INVALID_REMINDER_REWARD");
  }

  return `reward:${input.rewardId}:expiration:${timestamp}`;
}
