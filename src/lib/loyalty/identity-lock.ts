import type { Prisma } from "@/generated/prisma/client";

import { normalizePhoneNumber } from "@/lib/phone";

// Normalize phone numbers using the existing TEFF utility,
// while applying stricter validation for loyalty identities.
export function normalizeLoyaltyPhone(phone: string): string | null {
  if (typeof phone !== "string") {
    return null;
  }

  const trimmed = phone.trim();

  if (trimmed.length === 0 || trimmed.length > 50) {
    return null;
  }

  // Reject letters, extensions and unsupported characters
  // rather than silently removing them.
  if (!/^\+?[\d\s().-]+$/.test(trimmed)) {
    return null;
  }

  const normalized = normalizePhoneNumber(trimmed);

  if (!normalized || !/^\+[1-9]\d{7,14}$/.test(normalized)) {
    return null;
  }

  return normalized;
}

// Validate and deduplicate phone identities before
// acquiring any database locks.
export function normalizeLoyaltyPhoneLockIds(
  phones: readonly string[],
): string[] {
  const normalizedPhones: string[] = [];

  for (const phone of phones) {
    const normalized = normalizeLoyaltyPhone(phone);

    if (!normalized) {
      throw new Error("LOYALTY_INVALID_PHONE_IDENTITY");
    }

    normalizedPhones.push(normalized);
  }

  return [...new Set(normalizedPhones)].sort();
}

// Serialize loyalty identity operations for a phone.
//
// Required locking order:
// 1. Loyalty program lock.
// 2. Phone identity lock.
// 3. Existing membership lock, if applicable.
//
// The caller must supply an existing transaction.
export async function lockLoyaltyPhoneIdentity(
  tx: Prisma.TransactionClient,
  phone: string,
): Promise<string> {
  const normalized = normalizeLoyaltyPhone(phone);

  if (!normalized) {
    throw new Error("LOYALTY_INVALID_PHONE_IDENTITY");
  }

  await tx.$queryRaw`
    SELECT pg_advisory_xact_lock(
      hashtext('teff-loyalty-phone'),
      hashtext(${normalized})
    )::text
  `;

  return normalized;
}

// Acquire multiple phone identity locks in
// deterministic order.
//
// This will also support future verified
// phone-number change operations.
export async function lockLoyaltyPhoneIdentities(
  tx: Prisma.TransactionClient,
  phones: readonly string[],
): Promise<string[]> {
  const normalizedPhones = normalizeLoyaltyPhoneLockIds(phones);

  for (const phone of normalizedPhones) {
    await lockLoyaltyPhoneIdentity(tx, phone);
  }

  return normalizedPhones;
}
