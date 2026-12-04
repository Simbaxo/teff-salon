import { createHash } from "node:crypto";

// Keep this namespace stable across deployments and retries.
const WAIA_REWARDS_NAMESPACE = "teff-rewards-waia:v1:";

export function buildLoyaltyWaiaIdempotencyKey(
  notificationKey: string,
): string {
  if (typeof notificationKey !== "string" || !notificationKey.trim()) {
    throw new Error("LOYALTY_WAIA_INVALID_IDEMPOTENCY_KEY");
  }

  const bytes = createHash("sha256")
    .update(WAIA_REWARDS_NAMESPACE)
    .update(notificationKey)
    .digest()
    .subarray(0, 16);

  // Match WAIA's expected UUIDv4 format while preserving
  // deterministic keys for notification retries.
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = bytes.toString("hex");

  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join("-");
}
