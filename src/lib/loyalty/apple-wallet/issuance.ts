import type { Prisma } from "@/generated/prisma/client";

import { isLoyaltyAuthEnabled } from "../auth-enabled";
import { isLoyaltyWalletProviderEnabled } from "../wallet-config";

import { getOrCreateLoyaltyWalletPass } from "../wallet-pass-repository";
import { loadLoyaltyCustomerSession } from "../session-service";
import { loadLoyaltyWalletSyncData } from "../wallet-sync-data";

import { hashLoyaltyWalletContent } from "../wallet-content";

import {
  createLoyaltyWalletIdentityFingerprint,
  matchesLoyaltyWalletIdentityFingerprint,
} from "../wallet-identity";

type AppleWalletIssuanceInput = {
  token: string | null | undefined;
  now: Date;
};

// Prepare an authenticated Apple Wallet pass.
// All database operations occur inside the caller's transaction.
export async function prepareLoyaltyAppleWalletIssuance(
  tx: Prisma.TransactionClient,
  input: AppleWalletIssuanceInput,
) {
  const { token, now } = input;

  if (!isLoyaltyAuthEnabled() || !isLoyaltyWalletProviderEnabled("APPLE")) {
    return null;
  }

  // Resolve the current pass using the authenticated
  // membership, never a browser-supplied member ID.
  const issued = await getOrCreateLoyaltyWalletPass(tx, {
    token,
    provider: "APPLE",
    now,
  });

  if (!issued) {
    return null;
  }

  // Reload authoritative pass content through the shared
  // lifecycle and membership eligibility service.
  const data = await loadLoyaltyWalletSyncData(tx, {
    passId: issued.pass.id,
    now,
  });

  if (
    !data ||
    data.status !== "AVAILABLE" ||
    data.pass.provider !== "APPLE" ||
    data.pass.status !== "ACTIVE" ||
    data.pass.revision !== issued.pass.revision
  ) {
    return null;
  }

  const pass = await tx.loyaltyWalletPass.findUnique({
    where: {
      id: data.pass.id,
    },

    select: {
      authenticationTokenHash: true,
    },
  });

  if (!pass?.authenticationTokenHash) {
    throw new Error("LOYALTY_APPLE_WALLET_AUTHENTICATION_UNAVAILABLE");
  }

  return {
    data,

    authenticationTokenHash: pass.authenticationTokenHash,

    contentHash: hashLoyaltyWalletContent(data),
  };
}

export type PreparedLoyaltyAppleWalletIssuance = NonNullable<
  Awaited<ReturnType<typeof prepareLoyaltyAppleWalletIssuance>>
>;

type VerifyAppleWalletIssuanceInput = {
  token: string | null | undefined;
  prepared: PreparedLoyaltyAppleWalletIssuance;
  now: Date;
};

// Revalidate authorization and content after signing.
// Never create replacement passes during final verification.
export async function verifyLoyaltyAppleWalletIssuance(
  tx: Prisma.TransactionClient,
  input: VerifyAppleWalletIssuanceInput,
): Promise<boolean> {
  const { token, prepared, now } = input;

  if (!isLoyaltyAuthEnabled() || !isLoyaltyWalletProviderEnabled("APPLE")) {
    return false;
  }

  const session = await loadLoyaltyCustomerSession(tx, token, now);

  if (!session || !session.member.verifiedPhone) {
    return false;
  }

  const pass = await tx.loyaltyWalletPass.findUnique({
    where: {
      id: prepared.data.pass.id,
    },
  });

  if (
    !pass ||
    pass.memberId !== session.member.id ||
    pass.provider !== "APPLE" ||
    pass.status !== "ACTIVE" ||
    pass.suspendedAt !== null ||
    pass.revokedAt !== null ||
    pass.revision !== prepared.data.pass.revision ||
    pass.authenticationTokenVersion !==
      prepared.data.pass.authenticationTokenVersion ||
    pass.authenticationTokenHash !== prepared.authenticationTokenHash
  ) {
    return false;
  }

  const identityFingerprint = createLoyaltyWalletIdentityFingerprint({
    memberId: session.member.id,
    customerId: session.customerId,
    verifiedPhone: session.member.verifiedPhone,
  });

  if (
    !matchesLoyaltyWalletIdentityFingerprint(
      pass.identityFingerprint,
      identityFingerprint,
    )
  ) {
    return false;
  }

  // Recalculate content because expiration and daily
  // eligibility can change without a revision increment.
  const current = await loadLoyaltyWalletSyncData(tx, {
    passId: pass.id,
    now,
  });

  if (
    !current ||
    current.status !== "AVAILABLE" ||
    current.pass.provider !== "APPLE" ||
    current.pass.status !== "ACTIVE" ||
    current.pass.revision !== prepared.data.pass.revision
  ) {
    return false;
  }

  return hashLoyaltyWalletContent(current) === prepared.contentHash;
}
