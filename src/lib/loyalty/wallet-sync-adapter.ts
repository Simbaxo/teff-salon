import type { LoyaltyWalletProvider } from "@/generated/prisma/client";

import type { LoyaltyWalletSyncData } from "./wallet-sync-data";
import type { LoyaltyWalletSyncResult } from "./wallet-sync-outcome";

export type LoyaltyWalletSyncClaim = {
  jobId: string;
  lockToken: string;
  contentHash: string;
};

export type LoyaltyWalletSyncAdapter = {
  provider: LoyaltyWalletProvider;

  // The worker calls the adapter outside its database transactions.
  synchronize(
    data: LoyaltyWalletSyncData,
    claim: LoyaltyWalletSyncClaim,
  ): Promise<LoyaltyWalletSyncResult>;
};

export type LoyaltyWalletSyncAdapters = Partial<
  Record<LoyaltyWalletProvider, LoyaltyWalletSyncAdapter>
>;
