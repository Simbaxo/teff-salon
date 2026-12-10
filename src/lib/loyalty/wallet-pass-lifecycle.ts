import type { Prisma } from "@/generated/prisma/client";

import {
  createLoyaltyWalletIdentityFingerprint,
  matchesLoyaltyWalletIdentityFingerprint,
} from "./wallet-identity";

import { revokeLoyaltyWalletPass } from "./wallet-pass-revocation";
import { isValidLoyaltyWalletPassId } from "./wallet-security";

type WalletLifecycleInput = {
  passId: string;
  memberId: number;
  now: Date;
};

// The caller must hold the program and membership locks.
// This service changes Wallet status, not membership status.
export async function reconcileLoyaltyWalletPassLifecycle(
  tx: Prisma.TransactionClient,
  input: WalletLifecycleInput,
) {
  const { passId, memberId, now } = input;

  if (
    !isValidLoyaltyWalletPassId(passId) ||
    !Number.isSafeInteger(memberId) ||
    memberId < 1 ||
    memberId > 2_147_483_647 ||
    !(now instanceof Date) ||
    !Number.isFinite(now.getTime())
  ) {
    throw new Error("LOYALTY_WALLET_INVALID_LIFECYCLE_INPUT");
  }

  const pass = await tx.loyaltyWalletPass.findUnique({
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

          customer: {
            select: {
              phone: true,
            },
          },
        },
      },
    },
  });

  if (!pass || pass.memberId !== memberId) {
    throw new Error("LOYALTY_WALLET_PASS_NOT_FOUND");
  }

  // Permanent revocation always takes precedence.
  if (pass.status === "REVOKED") {
    return {
      status: "REVOKED" as const,
      changed: false,
      revision: pass.revision,
    };
  }

  if (pass.revokedAt !== null) {
    throw new Error("LOYALTY_WALLET_INCONSISTENT_REVOCATION");
  }

  const member = pass.member;

  // Identity changes require permanent revocation,
  // not temporary suspension.
  const identityMatches =
    member.verifiedPhone !== null &&
    matchesLoyaltyWalletIdentityFingerprint(
      pass.identityFingerprint,
      createLoyaltyWalletIdentityFingerprint({
        memberId: member.id,
        customerId: member.customerId,
        verifiedPhone: member.verifiedPhone,
      }),
    );

  if (!identityMatches) {
    const revoked = await revokeLoyaltyWalletPass(tx, {
      passId,
      memberId,
      now,
    });

    return {
      status: "REVOKED" as const,
      changed: revoked.status === "REVOKED",
      revision: revoked.revision,
    };
  }

  // Temporarily hide benefits when the membership
  // is suspended or its recorded phone is inconsistent.
  const shouldSuspend =
    member.status !== "ACTIVE" ||
    member.customer.phone !== member.verifiedPhone;

  const nextStatus = shouldSuspend
    ? ("SUSPENDED" as const)
    : ("ACTIVE" as const);

  if (pass.status === nextStatus) {
    return {
      status: nextStatus,
      changed: false,
      revision: pass.revision,
    };
  }

  if (pass.revision >= 2_147_483_647) {
    throw new Error("LOYALTY_WALLET_REVISION_LIMIT_REACHED");
  }

  const updated = await tx.loyaltyWalletPass.update({
    where: {
      id: pass.id,
    },

    data: {
      status: nextStatus,

      suspendedAt: shouldSuspend ? now : null,

      revision: {
        increment: 1,
      },

      nextReconcileAt: now,
    },

    select: {
      revision: true,
    },
  });

  // Preserve the lifecycle update even when the
  // corresponding Wallet provider is disabled.
  const job = await tx.loyaltyWalletSyncJob.upsert({
    where: {
      passId: pass.id,
    },

    create: {
      passId: pass.id,
      targetRevision: updated.revision,
      status: "PENDING",
      nextAttemptAt: now,
    },

    update: {
      targetRevision: updated.revision,
    },

    select: {
      id: true,
    },
  });

  // Never interrupt an active worker or automatically
  // retry an uncertain external provider operation.
  await tx.loyaltyWalletSyncJob.updateMany({
    where: {
      id: job.id,
      lockToken: null,
      lockedAt: null,

      OR: [
        {
          status: {
            in: ["PENDING", "COMPLETED"],
          },
        },
        {
          status: "FAILED",

          OR: [
            { lastError: null },
            {
              lastError: {
                notIn: ["PROVIDER_OUTCOME_UNCERTAIN", "PROCESSING_TIMEOUT"],
              },
            },
          ],
        },
      ],
    },

    data: {
      status: "PENDING",
      attempts: 0,
      nextAttemptAt: now,
      completedAt: null,
      lastError: null,
    },
  });

  return {
    status: nextStatus,
    changed: true,
    revision: updated.revision,
  };
}
