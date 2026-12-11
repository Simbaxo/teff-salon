import type { Prisma, LoyaltyWalletProvider } from "@/generated/prisma/client";

import {
  LOYALTY_WALLET_LIMITS,
  isLoyaltyWalletProviderEnabled,
  isLoyaltyWalletSyncEnabled,
} from "./wallet-config";

// Discover only passes that are due for reconciliation.
// Membership eligibility must be revalidated before scheduling.
export async function loadLoyaltyWalletReconciliationCandidates(
  tx: Prisma.TransactionClient,
  now: Date,
) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_WALLET_INVALID_RECONCILIATION_TIMESTAMP");
  }

  if (!isLoyaltyWalletSyncEnabled()) {
    return [];
  }

  const providers: LoyaltyWalletProvider[] = (
    ["APPLE", "GOOGLE"] as const
  ).filter(isLoyaltyWalletProviderEnabled);

  if (providers.length === 0) {
    return [];
  }

  return tx.loyaltyWalletPass.findMany({
    where: {
      provider: {
        in: providers,
      },

      status: {
        in: ["ACTIVE", "SUSPENDED"],
      },

      // Include new passes and previously checked passes
      // whose next reconciliation is now due.
      OR: [
        { nextReconcileAt: null },
        {
          nextReconcileAt: {
            lte: now,
          },
        },
      ],
    },

    select: {
      id: true,
      memberId: true,
      provider: true,
      status: true,

      revision: true,
      syncedRevision: true,

      syncedContentHash: true,
      lastReconciledAt: true,
      nextReconcileAt: true,
    },

    // Oldest due passes take priority.
    // Use the pass ID as a deterministic tie-breaker.
    orderBy: [
      {
        nextReconcileAt: {
          sort: "asc",
          nulls: "last",
        },
      },
      {
        id: "asc",
      },
    ],

    take: LOYALTY_WALLET_LIMITS.reconciliationBatchSize,
  });
}

export type LoyaltyWalletReconciliationCandidate = Awaited<
  ReturnType<typeof loadLoyaltyWalletReconciliationCandidates>
>[number];
