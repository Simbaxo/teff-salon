import type { LoyaltyWalletProvider } from "@/generated/prisma/client";

import type { LoyaltyWalletSyncData } from "./wallet-sync-data";
import type { LoyaltyWalletSyncResult } from "./wallet-sync-outcome";

export type LoyaltyWalletSyncAdapter = {
  provider: LoyaltyWalletProvider;

  // Synchronize an existing pass outside database transactions.
  synchronize(data: LoyaltyWalletSyncData): Promise<LoyaltyWalletSyncResult>;
};

export type LoyaltyWalletSyncAdapters = Partial<
  Record<LoyaltyWalletProvider, LoyaltyWalletSyncAdapter>
>;
