import { createHash } from "node:crypto";

import type { LoyaltyWalletSyncData } from "./wallet-sync-data";

// Increment when the displayed Wallet content or layout changes.
export const LOYALTY_WALLET_CONTENT_VERSION = 1;

export function buildLoyaltyWalletContent(data: LoyaltyWalletSyncData) {
  const common = {
    contentVersion: LOYALTY_WALLET_CONTENT_VERSION,
    provider: data.pass.provider,
    passId: data.pass.id,
    passStatus: data.pass.status,
  };

  // Unavailable passes must never contain customer
  // information or previously available benefits.
  if (data.status === "UNAVAILABLE") {
    return {
      ...common,

      availability: "UNAVAILABLE" as const,

      permanentlyRevoked: data.pass.status === "REVOKED",
    };
  }

  return {
    ...common,

    availability: "AVAILABLE" as const,

    firstName: data.customer.firstName,

    availableStamps: data.balance.availableStamps,
    requiredStamps: data.balance.requiredStamps,
    availableRewards: data.balance.availableRewards,

    programStatus: data.programStatus,

    canEarnStamps: data.canEarnStamps,
    canRedeemRewards: data.canRedeemRewards,
  };
}

export type LoyaltyWalletContent = ReturnType<typeof buildLoyaltyWalletContent>;

// Hash only the explicit, deterministic content projection.
// Exclude timestamps, synchronization revisions and credentials.
export function hashLoyaltyWalletContent(data: LoyaltyWalletSyncData): string {
  const content = buildLoyaltyWalletContent(data);

  return createHash("sha256")
    .update(JSON.stringify(content), "utf8")
    .digest("hex");
}

export function isValidLoyaltyWalletContentHash(
  value: unknown,
): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}
