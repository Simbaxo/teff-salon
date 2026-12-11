import type { Prisma } from "@/generated/prisma/client";

import { isLoyaltyWalletSyncEnabled } from "./wallet-config";

export const WALLET_RATE_LIMIT_CLEANUP = {
  batchSize: 250,
  retentionHours: 24,
} as const;

// Remove obsolete counters in bounded batches.
// Skip rows currently locked by active requests.
export async function cleanupExpiredLoyaltyWalletRateLimits(
  tx: Prisma.TransactionClient,
) {
  if (!isLoyaltyWalletSyncEnabled()) {
    return {
      deletedCount: 0,
    };
  }

  const deletedCount = await tx.$executeRaw`
    WITH candidates AS (
      SELECT "key"
      FROM "LoyaltyWalletRateLimit"
      WHERE "expiresAt" <= (
        (clock_timestamp() AT TIME ZONE 'UTC') -
        (${WALLET_RATE_LIMIT_CLEANUP.retentionHours}::int
          * INTERVAL '1 hour')
      )
      ORDER BY "expiresAt" ASC, "key" ASC
      LIMIT ${WALLET_RATE_LIMIT_CLEANUP.batchSize}
      FOR UPDATE SKIP LOCKED
    )
    DELETE FROM "LoyaltyWalletRateLimit" AS counters
    USING candidates
    WHERE counters."key" = candidates."key"
      AND counters."expiresAt" <= (
        (clock_timestamp() AT TIME ZONE 'UTC') -
        (${WALLET_RATE_LIMIT_CLEANUP.retentionHours}::int
          * INTERVAL '1 hour')
      )
  `;

  return {
    deletedCount,
  };
}
