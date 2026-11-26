import type { Prisma } from "@/generated/prisma/client";

import type { LoyaltyProgramConfig } from "./types";

import {
  getLoyaltyReminderWindow,
  type LoyaltyReminderType,
} from "./notification-reminder-timing";

import { validateLoyaltyConfig } from "./validate-config";

export const LOYALTY_REMINDER_BATCH_SIZE = 50;

const DAY_MS = 86_400_000;

export type LoyaltyReminderCandidate = {
  cursorId: number;

  memberId: number;
  customerId: number;

  rewardId: number | null;

  type: LoyaltyReminderType;
};

type ReminderCandidateInput = {
  program: LoyaltyProgramConfig;

  type: LoyaltyReminderType;

  now: Date;

  afterId?: number;
};

type ReminderCandidatePage = {
  candidates: LoyaltyReminderCandidate[];

  hasMore: boolean;

  nextCursor: number | null;
};

function buildPage(
  candidates: LoyaltyReminderCandidate[],
): ReminderCandidatePage {
  const hasMore = candidates.length > LOYALTY_REMINDER_BATCH_SIZE;

  const items = candidates.slice(0, LOYALTY_REMINDER_BATCH_SIZE);

  return {
    candidates: items,

    hasMore,

    nextCursor: hasMore ? (items.at(-1)?.cursorId ?? null) : null,
  };
}

// Read-only candidate discovery.
//
// The caller must hold the shared program lock.
//
// These records are only potential recipients.
// Membership identity, current benefit eligibility,
// consent and expiration must be revalidated
// before creating notifications.

export async function loadLoyaltyReminderCandidates(
  tx: Prisma.TransactionClient,
  input: ReminderCandidateInput,
): Promise<ReminderCandidatePage> {
  const { program, type, now } = input;

  const afterId = input.afterId ?? 0;

  if (
    !Number.isSafeInteger(afterId) ||
    afterId < 0 ||
    afterId > 2_147_483_647
  ) {
    throw new Error("LOYALTY_INVALID_REMINDER_CURSOR");
  }

  if (!validateLoyaltyConfig(program).valid) {
    throw new Error("LOYALTY_INVALID_PROGRAM_CONFIGURATION");
  }

  const window = getLoyaltyReminderWindow(type, now);

  if (
    program.status !== "ACTIVE" ||
    (!program.digitalNotificationsEnabled &&
      !program.whatsappNotificationsEnabled)
  ) {
    return buildPage([]);
  }

  // Tomorrow's reward reminder is digital-only.

  if (
    type === "REWARD_EXPIRING_1_DAY" &&
    !program.digitalNotificationsEnabled
  ) {
    return buildPage([]);
  }

  const eligibleMember: Prisma.LoyaltyMemberWhereInput = {
    status: "ACTIVE",

    verifiedPhone: {
      not: null,
    },

    phoneVerifiedAt: {
      lte: now,
    },

    termsAcceptedAt: {
      lte: now,
    },

    privacyPolicyAcceptedAt: {
      lte: now,
    },

    enrolledAt: {
      lte: now,
    },
  };

  // When digital notifications are disabled,
  // only members with WhatsApp consent can qualify.

  if (!program.digitalNotificationsEnabled) {
    eligibleMember.whatsappConsent = true;

    eligibleMember.whatsappConsentUpdatedAt = {
      lte: now,
    };
  }

  if (type === "REWARD_EXPIRING_7_DAYS" || type === "REWARD_EXPIRING_1_DAY") {
    const rewards = await tx.loyaltyReward.findMany({
      where: {
        id: {
          gt: afterId,
        },

        status: "AVAILABLE",

        expiresAt: {
          gte: window.startsAt,
          lt: window.endsBefore,
          gt: now,
        },

        member: {
          is: eligibleMember,
        },
      },

      select: {
        id: true,
        memberId: true,

        member: {
          select: {
            customerId: true,
          },
        },
      },

      orderBy: {
        id: "asc",
      },

      take: LOYALTY_REMINDER_BATCH_SIZE + 1,
    });

    return buildPage(
      rewards.map((reward) => ({
        cursorId: reward.id,

        memberId: reward.memberId,

        customerId: reward.member.customerId,

        rewardId: reward.id,

        type,
      })),
    );
  }

  // Translate the stamp expiration window into
  // the corresponding last-qualifying-visit window.
  //
  // This allows the database to use the existing
  // lastQualifyingVisitAt index.

  const inactivityMilliseconds = program.stampInactivityDays * DAY_MS;

  const activityStart = new Date(
    window.startsAt.getTime() - inactivityMilliseconds,
  );

  const activityEnd = new Date(
    window.endsBefore.getTime() - inactivityMilliseconds,
  );

  const members = await tx.loyaltyMember.findMany({
    where: {
      ...eligibleMember,

      id: {
        gt: afterId,
      },

      lastQualifyingVisitAt: {
        gte: activityStart,
        lt: activityEnd,
        lte: now,
      },

      stamps: {
        some: {
          status: "AVAILABLE",
        },
      },
    },

    select: {
      id: true,
      customerId: true,
    },

    orderBy: {
      id: "asc",
    },

    take: LOYALTY_REMINDER_BATCH_SIZE + 1,
  });

  return buildPage(
    members.map((member) => ({
      cursorId: member.id,

      memberId: member.id,
      customerId: member.customerId,

      rewardId: null,

      type,
    })),
  );
}
