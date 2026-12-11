import type { Prisma, LoyaltyWalletProvider } from "@/generated/prisma/client";

import { loadLoyaltyCustomerSession } from "./session-service";
import { loadLoyaltyMemberBalance } from "./member-balance";
import { isLoyaltyAuthEnabled } from "./auth-enabled";
import { isLoyaltyWalletProviderEnabled } from "./wallet-config";
import { toLoyaltyWalletBalance } from "./wallet-balance";
import { revokeLoyaltyWalletPass } from "./wallet-pass-revocation";
import {
  createLoyaltyWalletIdentityFingerprint,
  matchesLoyaltyWalletIdentityFingerprint,
} from "./wallet-identity";
import {
  generateLoyaltyWalletPassId,
  deriveAppleWalletAuthenticationToken,
  hashAppleWalletAuthenticationToken,
} from "./wallet-security";

type WalletPassInput = {
  token: string | null | undefined;
  provider: LoyaltyWalletProvider;
  now: Date;
};

// The caller must provide a protected database transaction.
// Never contact an external Wallet provider from this service.
export async function getOrCreateLoyaltyWalletPass(
  tx: Prisma.TransactionClient,
  input: WalletPassInput,
) {
  const { token, provider, now } = input;

  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_WALLET_INVALID_TIMESTAMP");
  }

  if (!isLoyaltyAuthEnabled() || !isLoyaltyWalletProviderEnabled(provider)) {
    return null;
  }

  // Resolve membership through the authenticated session.
  // Never trust a member ID supplied by the browser.
  const session = await loadLoyaltyCustomerSession(tx, token, now);

  if (!session) {
    return null;
  }

  const { program, member, customerId } = session;

  const balance = await loadLoyaltyMemberBalance(tx, {
    program,
    member,
    now,
  });

  const walletBalance = toLoyaltyWalletBalance(balance);

  if (!walletBalance) {
    return null;
  }

  const customer = await tx.customer.findUnique({
    where: {
      id: customerId,
    },
    select: {
      name: true,
    },
  });

  if (!customer) {
    return null;
  }

  if (!member.verifiedPhone) {
    return null;
  }

  const identityFingerprint = createLoyaltyWalletIdentityFingerprint({
    memberId: member.id,
    customerId,
    verifiedPhone: member.verifiedPhone,
  });

  // The session service already holds the membership lock.
  // Only one non-revoked pass per provider is permitted.
  const currentPasses = await tx.loyaltyWalletPass.findMany({
    where: {
      memberId: member.id,
      provider,
      status: {
        in: ["ACTIVE", "SUSPENDED"],
      },
    },
    orderBy: {
      generation: "desc",
    },
    take: 2,
  });

  if (currentPasses.length > 1) {
    throw new Error("LOYALTY_WALLET_MULTIPLE_CURRENT_PASSES");
  }

  let pass: (typeof currentPasses)[number] | null = currentPasses[0] ?? null;

  if (pass) {
    // Permanently revoke passes belonging to a previous identity.
    if (
      !matchesLoyaltyWalletIdentityFingerprint(
        pass.identityFingerprint,
        identityFingerprint,
      )
    ) {
      await revokeLoyaltyWalletPass(tx, {
        passId: pass.id,
        memberId: member.id,
        now,
      });

      // The replacement must have a new identifier and generation.
      pass = null;
    } else if (
      pass.status !== "ACTIVE" ||
      pass.suspendedAt !== null ||
      pass.revokedAt !== null
    ) {
      // Never implicitly reactivate a suspended pass.
      return null;
    }
  }

  if (!pass) {
    // Preserve all historical generations.
    const previous = await tx.loyaltyWalletPass.findFirst({
      where: {
        memberId: member.id,
        provider,
      },
      orderBy: {
        generation: "desc",
      },
      select: {
        generation: true,
      },
    });

    const generation = (previous?.generation ?? 0) + 1;

    if (
      !Number.isSafeInteger(generation) ||
      generation < 1 ||
      generation > 2_147_483_647
    ) {
      throw new Error("LOYALTY_WALLET_INVALID_GENERATION");
    }

    const passId = generateLoyaltyWalletPassId();

    const authenticationTokenHash =
      provider === "APPLE"
        ? hashAppleWalletAuthenticationToken(
            deriveAppleWalletAuthenticationToken(passId, 1),
          )
        : null;

    pass = await tx.loyaltyWalletPass.create({
      data: {
        id: passId,
        memberId: member.id,
        provider,
        status: "ACTIVE",

        generation,
        identityFingerprint,

        authenticationTokenHash,
        authenticationTokenVersion: 1,

        revision: 1,
        syncedRevision: 0,

        // New passes enter the reconciliation queue immediately.
        nextReconcileAt: now,
      },
    });
  }

  // Detect credential configuration changes before issuing
  // an Apple pass with an incompatible authentication token.
  if (provider === "APPLE") {
    const expectedHash = hashAppleWalletAuthenticationToken(
      deriveAppleWalletAuthenticationToken(
        pass.id,
        pass.authenticationTokenVersion,
      ),
    );

    if (pass.authenticationTokenHash !== expectedHash) {
      throw new Error("LOYALTY_WALLET_TOKEN_CONFIGURATION_MISMATCH");
    }
  }

  // Return an explicit server-side projection.
  // Do not expose authentication hashes or internal member records.
  return {
    pass: {
      id: pass.id,
      provider: pass.provider,
      externalId: pass.externalId,
      revision: pass.revision,
      authenticationTokenVersion: pass.authenticationTokenVersion,
    },

    customer: {
      firstName: customer.name.trim().split(/\s+/)[0] || "Cliente",
    },

    balance: walletBalance,

    programStatus: balance.programStatus,
    canEarnStamps: balance.canEarnStamps,
    canRedeemRewards: balance.canRedeemRewards,
    calculatedAt: balance.calculatedAt,
  };
}

export type LoyaltyWalletPassData = NonNullable<
  Awaited<ReturnType<typeof getOrCreateLoyaltyWalletPass>>
>;
