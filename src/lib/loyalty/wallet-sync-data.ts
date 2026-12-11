import type { Prisma } from "@/generated/prisma/client";

import { loadLoyaltyProgram } from "./program-repository";
import { loadLoyaltyMemberByCustomerId } from "./member-repository";
import { loadLoyaltyMemberBalance } from "./member-balance";
import { lockLoyaltyMember } from "./locks";
import { toLoyaltyWalletBalance } from "./wallet-balance";
import { isLoyaltyWalletProviderEnabled } from "./wallet-config";
import { isValidLoyaltyWalletPassId } from "./wallet-security";
import { reconcileLoyaltyWalletPassLifecycle } from "./wallet-pass-lifecycle";

type WalletSyncDataInput = {
  passId: string;
  now: Date;
};

// Internal data loader for background Wallet synchronization.
// Never expose this service directly through a public endpoint.
export async function loadLoyaltyWalletSyncData(
  tx: Prisma.TransactionClient,
  input: WalletSyncDataInput,
) {
  const { passId, now } = input;

  if (!isValidLoyaltyWalletPassId(passId)) {
    throw new Error("LOYALTY_WALLET_INVALID_PASS_ID");
  }

  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_WALLET_INVALID_TIMESTAMP");
  }

  // Preserve the existing program-before-membership lock order.
  const configuration = await loadLoyaltyProgram(tx, "SHARED");

  if (!configuration.success) {
    throw new Error("LOYALTY_WALLET_PROGRAM_UNAVAILABLE");
  }

  const program = configuration.data;

  const identity = await tx.loyaltyWalletPass.findUnique({
    where: {
      id: passId,
    },

    select: {
      memberId: true,
    },
  });

  if (!identity) {
    return null;
  }

  await lockLoyaltyMember(tx, identity.memberId);

  // Reload pass and membership state after acquiring the lock.
  let pass = await tx.loyaltyWalletPass.findUnique({
    where: {
      id: passId,
    },

    include: {
      member: {
        select: {
          id: true,
          customerId: true,
          status: true,
          verifiedPhone: true,
        },
      },
    },
  });

  if (
    !pass ||
    pass.memberId !== identity.memberId ||
    !isLoyaltyWalletProviderEnabled(pass.provider)
  ) {
    return null;
  }

  // Reconcile identity and temporary membership restrictions
  // before exposing any customer information.
  const lifecycle = await reconcileLoyaltyWalletPassLifecycle(tx, {
    passId: pass.id,
    memberId: pass.memberId,
    now,
  });

  // Lifecycle transitions may advance the synchronization
  // revision and change the persisted pass status.
  if (lifecycle.changed) {
    pass = await tx.loyaltyWalletPass.findUnique({
      where: {
        id: passId,
      },

      include: {
        member: {
          select: {
            id: true,
            customerId: true,
            status: true,
            verifiedPhone: true,
          },
        },
      },
    });

    if (
      !pass ||
      pass.memberId !== identity.memberId ||
      pass.status !== lifecycle.status ||
      pass.revision !== lifecycle.revision
    ) {
      throw new Error("LOYALTY_WALLET_LIFECYCLE_RELOAD_CONFLICT");
    }
  }

  const passData = {
    id: pass.id,
    provider: pass.provider,
    status: pass.status,
    externalId: pass.externalId,
    revision: pass.revision,
    authenticationTokenVersion: pass.authenticationTokenVersion,
  };

  // Invalid memberships must not expose customer benefits.
  if (
    pass.status !== "ACTIVE" ||
    pass.suspendedAt !== null ||
    pass.revokedAt !== null ||
    pass.member.status !== "ACTIVE" ||
    program.status === "DRAFT"
  ) {
    return {
      status: "UNAVAILABLE" as const,
      pass: passData,
      programStatus: program.status,
    };
  }

  const membership = await loadLoyaltyMemberByCustomerId(
    tx,
    pass.member.customerId,
    now,
  );

  if (!membership.success || membership.data.member.id !== pass.memberId) {
    return {
      status: "UNAVAILABLE" as const,
      pass: passData,
      programStatus: program.status,
    };
  }

  const balance = await loadLoyaltyMemberBalance(tx, {
    program,
    member: membership.data.member,
    now,
  });

  const walletBalance = toLoyaltyWalletBalance(balance);

  if (!walletBalance) {
    return {
      status: "UNAVAILABLE" as const,
      pass: passData,
      programStatus: program.status,
    };
  }

  const customer = await tx.customer.findUnique({
    where: {
      id: pass.member.customerId,
    },

    select: {
      name: true,
    },
  });

  if (!customer) {
    return {
      status: "UNAVAILABLE" as const,
      pass: passData,
      programStatus: program.status,
    };
  }

  return {
    status: "AVAILABLE" as const,

    pass: passData,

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

export type LoyaltyWalletSyncData = NonNullable<
  Awaited<ReturnType<typeof loadLoyaltyWalletSyncData>>
>;
