import type { Prisma, LoyaltyWalletProvider } from "@/generated/prisma/client";

import { isLoyaltyWalletProviderEnabled } from "./wallet-config";

// The caller must hold the exclusive program lock.
// Prioritize reconciliation without loading member balances.
export async function prioritizeLoyaltyWalletProgramReconciliation(
  tx: Prisma.TransactionClient,
  now: Date,
) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_WALLET_INVALID_RECONCILIATION_TIMESTAMP");
  }

  const providers: LoyaltyWalletProvider[] = (
    ["APPLE", "GOOGLE"] as const
  ).filter(isLoyaltyWalletProviderEnabled);

  if (providers.length === 0) {
    return {
      success: true as const,
      prioritizedCount: 0,
    };
  }

  await tx.$executeRaw`
    SAVEPOINT wallet_program_reconciliation
  `;

  let prioritizedCount: number;

  try {
    const updated = await tx.loyaltyWalletPass.updateMany({
      where: {
        provider: {
          in: providers,
        },

        status: {
          in: ["ACTIVE", "SUSPENDED"],
        },

        // Preserve passes that are already due.
        OR: [
          { nextReconcileAt: null },
          {
            nextReconcileAt: {
              gt: now,
            },
          },
        ],
      },

      data: {
        nextReconcileAt: now,
      },
    });

    prioritizedCount = updated.count;
  } catch {
    await tx.$executeRaw`
      ROLLBACK TO SAVEPOINT wallet_program_reconciliation
    `;

    await tx.$executeRaw`
      RELEASE SAVEPOINT wallet_program_reconciliation
    `;

    console.warn("TEFF Rewards: Program Wallet reconciliation deferred.");

    return {
      success: false as const,
      prioritizedCount: 0,
    };
  }

  await tx.$executeRaw`
    RELEASE SAVEPOINT wallet_program_reconciliation
  `;

  return {
    success: true as const,
    prioritizedCount,
  };
}
