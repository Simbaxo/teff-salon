import type { Prisma } from "@/generated/prisma/client";

import { isLoyaltyWalletProviderEnabled } from "./wallet-config";
import { scheduleLoyaltyWalletSync } from "./wallet-sync-scheduler";

type OptionalWalletSyncInput = {
  memberId: number;
  now: Date;
};

// Isolate optional Wallet scheduling from essential
// loyalty and financial operations.
export async function scheduleOptionalLoyaltyWalletSync(
  tx: Prisma.TransactionClient,
  input: OptionalWalletSyncInput,
) {
  // Avoid database queries when both providers are disabled.
  if (
    !isLoyaltyWalletProviderEnabled("APPLE") &&
    !isLoyaltyWalletProviderEnabled("GOOGLE")
  ) {
    return {
      success: true as const,
      scheduledCount: 0,
    };
  }

  await tx.$executeRaw`
    SAVEPOINT loyalty_wallet_sync
  `;

  let scheduledCount: number;

  try {
    const result = await scheduleLoyaltyWalletSync(tx, input);

    scheduledCount = result.scheduledCount;
  } catch {
    // Restore the surrounding PostgreSQL transaction
    // before continuing essential business operations.
    await tx.$executeRaw`
      ROLLBACK TO SAVEPOINT loyalty_wallet_sync
    `;

    await tx.$executeRaw`
      RELEASE SAVEPOINT loyalty_wallet_sync
    `;

    console.warn(
      "TEFF Rewards: Optional Wallet synchronization scheduling failed.",
    );

    return {
      success: false as const,
      scheduledCount: 0,
    };
  }

  await tx.$executeRaw`
    RELEASE SAVEPOINT loyalty_wallet_sync
  `;

  return {
    success: true as const,
    scheduledCount,
  };
}
