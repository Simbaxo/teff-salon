import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { cleanupExpiredLoyaltyWalletRateLimits } from "./wallet-rate-limit-cleanup";
import {
  LOYALTY_WALLET_LIMITS,
  isLoyaltyWalletSyncEnabled,
} from "./wallet-config";
import { loadLoyaltyWalletReconciliationCandidates } from "./wallet-reconciliation-candidates";
import { reconcileLoyaltyWalletPass } from "./wallet-reconciliation";
import { lockLoyaltyProgramForOperation, lockLoyaltyMember } from "./locks";

const transactionOptions = {
  isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
  maxWait: 5000,
  timeout: 10000,
};

function createStatistics() {
  return {
    candidates: 0,
    evaluated: 0,
    scheduled: 0,
    unchanged: 0,
    alreadyScheduled: 0,
    recoveryRequired: 0,
    revoked: 0,
    skipped: 0,
    deferred: 0,
    errors: 0,
    backoffErrors: 0,
    expiredRateLimitsDeleted: 0,
    rateLimitCleanupErrors: 0,
  };
}

export async function runLoyaltyWalletReconciliationWorker(
  prisma: PrismaClient,
) {
  const startedAt = new Date();
  const statistics = createStatistics();

  // Disabled workers must not perform database queries.
  if (!isLoyaltyWalletSyncEnabled()) {
    return {
      status: "disabled" as const,
      ...statistics,
      startedAt,
      finishedAt: new Date(),
    };
  }

  // Verify the database identity before performing mutations.
  const expectedDatabase =
    process.env.NODE_ENV === "production"
      ? "neondb"
      : "teff_rewards_history_test";

  const identity = await prisma.$queryRaw<{ database: string }[]>`
    SELECT current_database() AS database
  `;

  if (identity[0]?.database !== expectedDatabase) {
    throw new Error("LOYALTY_WALLET_DATABASE_MISMATCH");
  }

  const candidates = await prisma.$transaction(
    (tx) => loadLoyaltyWalletReconciliationCandidates(tx, new Date()),
    transactionOptions,
  );

  statistics.candidates = candidates.length;

  // Reuse the existing maintenance execution.
  // Cleanup failures must not interrupt pass reconciliation.
  try {
    const cleanup = await prisma.$transaction(
      (tx) => cleanupExpiredLoyaltyWalletRateLimits(tx),
      {
        ...transactionOptions,
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      },
    );

    statistics.expiredRateLimitsDeleted = cleanup.deletedCount;
  } catch {
    statistics.rateLimitCleanupErrors++;

    console.warn("TEFF Rewards: Wallet rate-limit cleanup failed.");
  }

  for (const [index, candidate] of candidates.entries()) {
    // Stop starting new transactions when the execution
    // budget has been reached.
    if (
      Date.now() - startedAt.getTime() >=
      LOYALTY_WALLET_LIMITS.reconciliationExecutionBudgetMs
    ) {
      statistics.deferred = candidates.length - index;
      break;
    }

    try {
      const outcome = await prisma.$transaction(
        (tx) =>
          reconcileLoyaltyWalletPass(tx, {
            passId: candidate.id,
            now: new Date(),
          }),
        transactionOptions,
      );

      statistics.evaluated++;

      switch (outcome.status) {
        case "SCHEDULED":
          statistics.scheduled++;
          break;

        case "UNCHANGED":
          statistics.unchanged++;
          break;

        case "ALREADY_SCHEDULED":
          statistics.alreadyScheduled++;
          break;

        case "RECOVERY_REQUIRED":
          statistics.recoveryRequired++;
          break;

        case "REVOKED":
          statistics.revoked++;
          break;

        case "DISABLED":
        case "UNAVAILABLE":
        case "NOT_DUE":
          statistics.skipped++;
          break;
      }
    } catch {
      statistics.errors++;

      // A problematic pass must not permanently occupy
      // the first position in the reconciliation queue.
      try {
        if (!isLoyaltyWalletSyncEnabled()) {
          continue;
        }

        await prisma.$transaction(async (tx) => {
          await lockLoyaltyProgramForOperation(tx);
          await lockLoyaltyMember(tx, candidate.memberId);

          const now = new Date();

          const nextReconcileAt = new Date(
            now.getTime() +
              LOYALTY_WALLET_LIMITS.reconciliationErrorDelayMinutes * 60_000,
          );

          // Do not overwrite newer reconciliation results
          // committed by another worker.
          await tx.loyaltyWalletPass.updateMany({
            where: {
              id: candidate.id,
              memberId: candidate.memberId,

              revision: candidate.revision,

              lastReconciledAt: candidate.lastReconciledAt,

              nextReconcileAt: candidate.nextReconcileAt,

              status: {
                in: ["ACTIVE", "SUSPENDED"],
              },
            },

            data: {
              nextReconcileAt,
            },
          });
        }, transactionOptions);
      } catch {
        statistics.backoffErrors++;
      }

      // Never log customer information or credentials.
      console.warn("TEFF Rewards: Wallet reconciliation failed.");
    }
  }

  return {
    status:
      statistics.errors > 0 || statistics.deferred > 0
        ? ("incomplete" as const)
        : ("completed" as const),

    ...statistics,
    startedAt,
    finishedAt: new Date(),
  };
}
