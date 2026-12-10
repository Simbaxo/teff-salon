import type { Prisma } from "@/generated/prisma/client";

import { isValidLoyaltyWalletPassId } from "./wallet-security";

type RevokeWalletPassInput = {
  passId: string;
  memberId: number;
  now: Date;
};

// The caller must hold the program and membership locks.
// Revocation is permanent and independent of provider activation.
export async function revokeLoyaltyWalletPass(
  tx: Prisma.TransactionClient,
  input: RevokeWalletPassInput,
) {
  const { passId, memberId, now } = input;

  if (!isValidLoyaltyWalletPassId(passId)) {
    throw new Error("LOYALTY_WALLET_INVALID_PASS_ID");
  }

  if (
    !Number.isSafeInteger(memberId) ||
    memberId < 1 ||
    memberId > 2_147_483_647
  ) {
    throw new Error("LOYALTY_WALLET_INVALID_MEMBER_ID");
  }

  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_WALLET_INVALID_TIMESTAMP");
  }

  const pass = await tx.loyaltyWalletPass.findUnique({
    where: {
      id: passId,
    },
  });

  if (!pass || pass.memberId !== memberId) {
    throw new Error("LOYALTY_WALLET_PASS_NOT_FOUND");
  }

  // Repeated revocation must not modify historical records.
  if (pass.status === "REVOKED") {
    if (pass.revokedAt === null) {
      throw new Error("LOYALTY_WALLET_INCONSISTENT_REVOCATION");
    }

    return {
      status: "ALREADY_REVOKED" as const,
      passId: pass.id,
      revision: pass.revision,
    };
  }

  if (pass.revokedAt !== null || pass.revision >= 2_147_483_647) {
    throw new Error("LOYALTY_WALLET_INVALID_REVOCATION_STATE");
  }

  // Preserve the pass identifier and authentication credentials.
  // Old devices must only receive redacted pass information.
  const revoked = await tx.loyaltyWalletPass.update({
    where: {
      id: pass.id,
    },

    data: {
      status: "REVOKED",
      revokedAt: now,

      revision: {
        increment: 1,
      },
    },

    select: {
      id: true,
      revision: true,
    },
  });

  // Record the final invalidation even when the provider
  // is temporarily disabled.
  const job = await tx.loyaltyWalletSyncJob.upsert({
    where: {
      passId: revoked.id,
    },

    create: {
      passId: revoked.id,
      targetRevision: revoked.revision,
      status: "PENDING",
      nextAttemptAt: now,
    },

    update: {
      targetRevision: revoked.revision,
    },

    select: {
      id: true,
    },
  });

  // Preserve active claims and uncertain provider outcomes.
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
    status: "REVOKED" as const,
    passId: revoked.id,
    revision: revoked.revision,
  };
}
