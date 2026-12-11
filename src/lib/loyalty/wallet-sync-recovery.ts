import type { Prisma } from "@/generated/prisma/client";

import {
  LOYALTY_WALLET_LIMITS,
  isLoyaltyWalletProviderEnabled,
  isLoyaltyWalletSyncEnabled,
} from "./wallet-config";

// Interrupted Apple refresh hints can be retried within the attempt limit.
// Other interrupted provider writes require reconciliation.
export async function recoverStuckLoyaltyWalletSyncJobs(
  tx: Prisma.TransactionClient,
  now: Date,
) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_WALLET_INVALID_TIMESTAMP");
  }

  if (!isLoyaltyWalletSyncEnabled()) {
    return {
      recoveredCount: 0,
    };
  }

  const cutoff = new Date(
    now.getTime() - LOYALTY_WALLET_LIMITS.lockTimeoutMinutes * 60_000,
  );

  const expiredClaim: Prisma.LoyaltyWalletSyncJobWhereInput = {
    status: "PROCESSING",
    OR: [
      { lockedAt: { lte: cutoff } },
      { lockedAt: null },
      { lockToken: null },
    ],
  };

  const releasedClaim = {
    lockedAt: null,
    lockToken: null,
    completedAt: null,
  };

  const requeued = isLoyaltyWalletProviderEnabled("APPLE")
    ? await tx.loyaltyWalletSyncJob.updateMany({
        where: {
          ...expiredClaim,
          attempts: { lt: LOYALTY_WALLET_LIMITS.maxAttempts },
          pass: { provider: "APPLE" },
        },
        data: {
          ...releasedClaim,
          status: "PENDING",
          nextAttemptAt: now,
          lastError: "PROCESSING_TIMEOUT",
        },
      })
    : { count: 0 };

  // Requeued claims are no longer PROCESSING, so this matches only the remainder.
  const failed = await tx.loyaltyWalletSyncJob.updateMany({
    where: expiredClaim,
    data: {
      ...releasedClaim,
      status: "FAILED",
      nextAttemptAt: null,
      lastError: "PROCESSING_TIMEOUT",
    },
  });

  return {
    recoveredCount: requeued.count + failed.count,
  };
}
