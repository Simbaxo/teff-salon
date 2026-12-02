import { Prisma, type PrismaClient } from "@/generated/prisma/client";

import { loadLoyaltyProgram } from "./program-repository";

import { loadLoyaltyReminderCandidates } from "./notification-reminder-candidates";

import { processLoyaltyReminderCandidate } from "./notification-reminder-processing";

import { getLoyaltyLocalDate } from "./dates";

import type { LoyaltyReminderType } from "./notification-reminder-timing";

const REMINDER_TYPES: readonly LoyaltyReminderType[] = [
  "REWARD_EXPIRING_7_DAYS",
  "REWARD_EXPIRING_1_DAY",
  "STAMPS_EXPIRING_30_DAYS",
];

const MAX_BATCHES_PER_TYPE = 20;
const MAX_RUN_TIME_MS = 30_000;

const transactionOptions = {
  isolationLevel: Prisma.TransactionIsolationLevel.Serializable,

  maxWait: 5000,
  timeout: 15000,
};

type ReminderRunStatistics = {
  batches: number;

  candidates: number;
  created: number;
  duplicates: number;
  skipped: number;
  failed: number;

  digitalCardCount: number;
  whatsappCount: number;

  completed: boolean;
  nextCursor: number | null;
};

function createStatistics(): ReminderRunStatistics {
  return {
    batches: 0,

    candidates: 0,
    created: 0,
    duplicates: 0,
    skipped: 0,
    failed: 0,

    digitalCardCount: 0,
    whatsappCount: 0,

    completed: false,
    nextCursor: null,
  };
}

// Run daily notification reminder maintenance.
//
// No external messages are sent here.
//
// Candidate discovery and individual processing
// use separate, bounded database transactions.

export async function runLoyaltyReminderMaintenance(prisma: PrismaClient) {
  const startedAt = new Date();
  const deadline = startedAt.getTime() + MAX_RUN_TIME_MS;

  const reportingDate = getLoyaltyLocalDate(startedAt);

  const statistics: Record<LoyaltyReminderType, ReminderRunStatistics> = {
    REWARD_EXPIRING_7_DAYS: createStatistics(),
    REWARD_EXPIRING_1_DAY: createStatistics(),
    STAMPS_EXPIRING_30_DAYS: createStatistics(),
  };

  for (const type of REMINDER_TYPES) {
    const current = statistics[type];

    let afterId = 0;

    for (let batch = 0; batch < MAX_BATCHES_PER_TYPE; batch++) {
      const now = new Date();

      // Never continue a reminder run across
      // different Colombia-local calendar dates.

      if (
        now.getTime() >= deadline ||
        getLoyaltyLocalDate(now) !== reportingDate
      ) {
        break;
      }

      const page = await prisma.$transaction(async (tx) => {
        const configuration = await loadLoyaltyProgram(tx, "SHARED");

        if (!configuration.success) {
          throw new Error("LOYALTY_PROGRAM_UNAVAILABLE");
        }

        return loadLoyaltyReminderCandidates(tx, {
          program: configuration.data,
          type,
          now,
          afterId,
        });
      }, transactionOptions);

      current.batches++;

      for (const candidate of page.candidates) {
        const candidateNow = new Date();

        if (
          candidateNow.getTime() >= deadline ||
          getLoyaltyLocalDate(candidateNow) !== reportingDate
        ) {
          break;
        }

        current.candidates++;

        try {
          const result = await prisma.$transaction(
            (tx) =>
              processLoyaltyReminderCandidate(tx, {
                candidate,
                now: candidateNow,
              }),
            transactionOptions,
          );

          current.created += result.createdCount;

          current.duplicates += result.duplicateCount;

          current.digitalCardCount += result.digitalCardCount;

          current.whatsappCount += result.whatsappCount;

          if (result.status === "SKIPPED") {
            current.skipped++;
          }

          if (result.status === "FAILED") {
            current.failed++;
          }
        } catch {
          current.failed++;

          // Never expose phone numbers,
          // notification content or session data.

          console.warn("TEFF Rewards: Reminder candidate processing failed.");
        }

        afterId = candidate.cursorId;

        current.nextCursor = afterId;
      }

      // An interrupted batch must not be reported as completed.
      if (
        Date.now() >= deadline ||
        getLoyaltyLocalDate(new Date()) !== reportingDate
      ) {
        break;
      }

      if (!page.hasMore) {
        current.completed = true;
        current.nextCursor = null;

        break;
      }

      if (page.nextCursor === null || page.nextCursor !== afterId) {
        throw new Error("LOYALTY_REMINDER_CURSOR_CONFLICT");
      }
    }
  }

  const results = Object.values(statistics);

  const completed = results.every((item) => item.completed);

  const totals = results.reduce(
    (total, item) => ({
      candidates: total.candidates + item.candidates,

      created: total.created + item.created,

      duplicates: total.duplicates + item.duplicates,

      skipped: total.skipped + item.skipped,

      failed: total.failed + item.failed,

      digitalCardCount: total.digitalCardCount + item.digitalCardCount,

      whatsappCount: total.whatsappCount + item.whatsappCount,
    }),
    {
      candidates: 0,
      created: 0,
      duplicates: 0,
      skipped: 0,
      failed: 0,
      digitalCardCount: 0,
      whatsappCount: 0,
    },
  );

  return {
    reportingDate,

    startedAt,
    finishedAt: new Date(),

    completed,

    successful: completed && totals.failed === 0,

    totals,

    byType: statistics,
  };
}
