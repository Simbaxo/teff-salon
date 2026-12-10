import type { Prisma } from "@/generated/prisma/client";

import {
  LOYALTY_WALLET_LIMITS,
  isLoyaltyWalletSyncEnabled,
} from "./wallet-config";

// Interrupted provider requests may have completed externally.
// Never automatically release them for another update.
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

  const recovered = await tx.loyaltyWalletSyncJob.updateMany({
    where: {
      status: "PROCESSING",

      OR: [
        {
          lockedAt: {
            lte: cutoff,
          },
        },
        { lockedAt: null },
        { lockToken: null },
      ],
    },

    data: {
      status: "FAILED",

      lockedAt: null,
      lockToken: null,

      nextAttemptAt: null,
      completedAt: null,

      lastError: "PROCESSING_TIMEOUT",
    },
  });

  return {
    recoveredCount: recovered.count,
  };
}
