import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import {
  LOYALTY_WALLET_LIMITS,
  isLoyaltyWalletProviderEnabled,
  isLoyaltyWalletSyncEnabled,
} from "./wallet-config";
import {
  loadPendingLoyaltyWalletSyncJobs,
  claimLoyaltyWalletSyncJob,
} from "./wallet-sync-queue";
import { loadLoyaltyWalletSyncData } from "./wallet-sync-data";
import { hashLoyaltyWalletContent } from "./wallet-content";
import { recordLoyaltyWalletSyncOutcome } from "./wallet-sync-outcome";
import { recoverStuckLoyaltyWalletSyncJobs } from "./wallet-sync-recovery";
import { lockLoyaltyProgramForOperation, lockLoyaltyMember } from "./locks";
import type { LoyaltyWalletSyncAdapters } from "./wallet-sync-adapter";
import type { LoyaltyWalletSyncResult } from "./wallet-sync-outcome";

const transactionOptions = {
  isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
  maxWait: 5000,
  timeout: 10000,
};

function createStatistics() {
  return {
    candidates: 0,
    claimed: 0,
    completed: 0,
    newerRevisionPending: 0,
    continued: 0,
    retriesScheduled: 0,
    failed: 0,
    skipped: 0,
    recovered: 0,
    claimLost: 0,
    deferred: 0,
    errors: 0,
  };
}

export async function runLoyaltyWalletSyncWorker(
  prisma: PrismaClient,
  adapters: LoyaltyWalletSyncAdapters,
) {
  const startedAt = new Date();
  const statistics = createStatistics();

  if (!isLoyaltyWalletSyncEnabled()) {
    return {
      status: "disabled" as const,
      ...statistics,
      startedAt,
      finishedAt: new Date(),
    };
  }

  // Require an adapter for every enabled provider before
  // making any synchronization queue changes.
  for (const provider of ["APPLE", "GOOGLE"] as const) {
    if (
      isLoyaltyWalletProviderEnabled(provider) &&
      adapters[provider]?.provider !== provider
    ) {
      throw new Error("LOYALTY_WALLET_ADAPTER_NOT_CONFIGURED");
    }
  }

  // Verify actual database identity before queue mutations.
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

  const candidates = await prisma.$transaction(async (tx) => {
    const recovered = await recoverStuckLoyaltyWalletSyncJobs(tx, new Date());

    statistics.recovered = recovered.recoveredCount;

    return loadPendingLoyaltyWalletSyncJobs(tx, new Date());
  }, transactionOptions);

  statistics.candidates = candidates.length;

  for (const [index, candidate] of candidates.entries()) {
    if (
      Date.now() - startedAt.getTime() >=
      LOYALTY_WALLET_LIMITS.executionBudgetMs
    ) {
      statistics.deferred = candidates.length - index;
      break;
    }

    try {
      const claim = await prisma.$transaction(async (tx) => {
        await lockLoyaltyProgramForOperation(tx);

        const pass = await tx.loyaltyWalletPass.findUnique({
          where: { id: candidate.passId },
          select: { memberId: true },
        });

        if (!pass) {
          return null;
        }

        await lockLoyaltyMember(tx, pass.memberId);

        return claimLoyaltyWalletSyncJob(tx, {
          jobId: candidate.id,
          now: new Date(),
        });
      }, transactionOptions);

      if (!claim) {
        statistics.skipped++;
        continue;
      }

      statistics.claimed++;

      const { job, claimedRevision } = claim;
      const lockToken = job.lockToken;

      if (!lockToken) {
        throw new Error("LOYALTY_WALLET_INVALID_SYNC_CLAIM");
      }

      // Reload authoritative data immediately before delivery.
      const ready = await prisma.$transaction(async (tx) => {
        const data = await loadLoyaltyWalletSyncData(tx, {
          passId: job.passId,
          now: new Date(),
        });

        if (!data) {
          return {
            status: "UNAVAILABLE" as const,
          };
        }

        const current = await tx.loyaltyWalletSyncJob.findFirst({
          where: {
            id: job.id,
            passId: job.passId,
            status: "PROCESSING",
            lockToken,
            targetRevision: data.pass.revision,
          },
          select: { targetRevision: true },
        });

        if (!current) {
          return {
            status: "CLAIM_LOST" as const,
          };
        }

        return {
          status: "READY" as const,
          data,
          revision: current.targetRevision,
        };
      }, transactionOptions);

      if (ready.status === "CLAIM_LOST") {
        statistics.claimLost++;
        continue;
      }

      let result: LoyaltyWalletSyncResult;

      let processedRevision = claimedRevision;
      let processedContentHash: string | null = null;

      if (ready.status !== "READY") {
        result = {
          success: false,
          reason: "CONFIGURATION_ERROR",
          retryable: false,
        };
      } else {
        processedRevision = ready.revision;

        const adapter = adapters[ready.data.pass.provider];

        if (
          !adapter ||
          !isLoyaltyWalletProviderEnabled(ready.data.pass.provider) ||
          !isLoyaltyWalletSyncEnabled()
        ) {
          result = {
            success: false,
            reason: "CONFIGURATION_ERROR",
            retryable: false,
          };
        } else {
          try {
            // Capture the exact content submitted to the provider.
            processedContentHash = hashLoyaltyWalletContent(ready.data);

            // External requests must remain outside transactions.
            result = await adapter.synchronize(ready.data, {
              jobId: job.id,
              lockToken,
              contentHash: processedContentHash,
            });
          } catch {
            result = {
              success: false,
              reason: "PROVIDER_OUTCOME_UNCERTAIN",
              retryable: false,
            };
          }
        }
      }

      const outcome = await prisma.$transaction(async (tx) => {
        await lockLoyaltyProgramForOperation(tx);
        await lockLoyaltyMember(tx, job.pass.memberId);

        return recordLoyaltyWalletSyncOutcome(tx, {
          jobId: job.id,
          lockToken,
          claimedRevision: processedRevision,
          contentHash: processedContentHash,
          result,
          now: new Date(),
        });
      }, transactionOptions);

      switch (outcome.status) {
        case "COMPLETED":
          statistics.completed++;
          break;

        case "NEWER_REVISION_PENDING":
          statistics.newerRevisionPending++;
          break;

        case "CONTINUED":
          statistics.continued++;
          break;

        case "RETRY_SCHEDULED":
          statistics.retriesScheduled++;
          break;

        case "FAILED":
          statistics.failed++;
          break;

        case "CLAIM_LOST":
          statistics.claimLost++;
          break;
      }
    } catch {
      statistics.errors++;

      // Never log customer information or provider credentials.
      // Interrupted claims are handled by the recovery service.
      console.warn("TEFF Rewards: Wallet synchronization failed.");
    }
  }

  return {
    status:
      statistics.errors > 0 || statistics.claimLost > 0
        ? ("incomplete" as const)
        : ("completed" as const),

    ...statistics,
    startedAt,
    finishedAt: new Date(),
  };
}
