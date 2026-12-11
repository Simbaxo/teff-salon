import type { Prisma } from "@/generated/prisma/client";

import { getLoyaltyAppleWalletConfig } from "./config";

import {
  isValidLoyaltyWalletPassId,
  verifyAppleWalletAuthenticationToken,
} from "../wallet-security";

import { lockLoyaltyProgramForOperation, lockLoyaltyMember } from "../locks";

const APPLE_AUTHORIZATION_PATTERN = /^ApplePass ([A-Za-z0-9_-]{43})$/i;

type AppleWalletAuthenticationInput = {
  authorization: string | null;
  passTypeIdentifier: string;
  serialNumber: string;
};

// Extract only the expected Apple Wallet authentication scheme.
// Never accept customer session tokens or query-string credentials.
export function parseAppleWalletAuthorization(
  authorization: string | null,
): string | null {
  if (typeof authorization !== "string" || authorization.length > 100) {
    return null;
  }

  const match = APPLE_AUTHORIZATION_PATTERN.exec(authorization);

  return match?.[1] ?? null;
}

// Validate the pass type against server configuration.
export function isConfiguredAppleWalletPassType(
  passTypeIdentifier: unknown,
): boolean {
  if (
    typeof passTypeIdentifier !== "string" ||
    passTypeIdentifier.length > 255
  ) {
    return false;
  }

  const config = getLoyaltyAppleWalletConfig();

  return config !== null && passTypeIdentifier === config.passTypeIdentifier;
}

// Authenticate an installed Apple Wallet pass.
//
// The caller must supply a ReadCommitted transaction.
// Preserve program-before-membership lock ordering.
//
// Do not require an active customer session or membership.
// Suspended and revoked passes still require secure updates.
export async function authenticateLoyaltyAppleWalletPass(
  tx: Prisma.TransactionClient,
  input: AppleWalletAuthenticationInput,
) {
  const { authorization, passTypeIdentifier, serialNumber } = input;

  if (
    !isConfiguredAppleWalletPassType(passTypeIdentifier) ||
    !isValidLoyaltyWalletPassId(serialNumber)
  ) {
    return null;
  }

  const token = parseAppleWalletAuthorization(authorization);

  if (!token) {
    return null;
  }

  // Perform an initial authentication check before
  // acquiring program and membership locks.
  const initial = await tx.loyaltyWalletPass.findUnique({
    where: {
      id: serialNumber,
    },

    select: {
      memberId: true,
      provider: true,
      authenticationTokenHash: true,
    },
  });

  if (
    !initial ||
    initial.provider !== "APPLE" ||
    !verifyAppleWalletAuthenticationToken(
      token,
      initial.authenticationTokenHash,
    )
  ) {
    return null;
  }

  await lockLoyaltyProgramForOperation(tx);
  await lockLoyaltyMember(tx, initial.memberId);

  // Reload authentication state after acquiring locks.
  const pass = await tx.loyaltyWalletPass.findUnique({
    where: {
      id: serialNumber,
    },

    select: {
      id: true,
      memberId: true,
      provider: true,
      status: true,
      generation: true,
      revision: true,
      authenticationTokenHash: true,
      authenticationTokenVersion: true,
    },
  });

  if (
    !pass ||
    pass.provider !== "APPLE" ||
    pass.memberId !== initial.memberId ||
    !verifyAppleWalletAuthenticationToken(token, pass.authenticationTokenHash)
  ) {
    return null;
  }

  // Return only the internal information required
  // by authenticated Apple Wallet operations.
  return {
    id: pass.id,
    memberId: pass.memberId,
    provider: pass.provider,
    status: pass.status,
    generation: pass.generation,
    revision: pass.revision,
    authenticationTokenVersion: pass.authenticationTokenVersion,
  };
}

export type AuthenticatedLoyaltyAppleWalletPass = NonNullable<
  Awaited<ReturnType<typeof authenticateLoyaltyAppleWalletPass>>
>;
