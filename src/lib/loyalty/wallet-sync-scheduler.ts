import type { Prisma } from "@/generated/prisma/client";

import { isLoyaltyWalletProviderEnabled } from "./wallet-config";

type ScheduleWalletSyncInput = {
  memberId: number;
  now: Date;
  applePassId?: string;
};

// The caller must hold the program and membership locks.
// Schedule synchronization without contacting external providers.
export async function scheduleLoyaltyWalletSync(
  tx: Prisma.TransactionClient,
  input: ScheduleWalletSyncInput,
) {
  const { memberId, now, applePassId } = input;

  if (
    !Number.isSafeInteger(memberId) ||
    memberId <= 0 ||
    memberId > 2_147_483_647
  ) {
    throw new Error("LOYALTY_WALLET_INVALID_MEMBER_ID");
  }

  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_WALLET_INVALID_TIMESTAMP");
  }

  const passes = await tx.loyaltyWalletPass.findMany({
    where:
      applePassId === undefined
        ? { memberId, status: { in: ["ACTIVE", "SUSPENDED"] } }
        : { id: applePassId, memberId, provider: "APPLE" },

    select: {
      id: true,
      provider: true,
    },
  });

  let scheduledCount = 0;

  for (const pass of passes) {
    if (!isLoyaltyWalletProviderEnabled(pass.provider)) {
      continue;
    }

    // Advance the desired revision atomically.
    const updatedPass = await tx.loyaltyWalletPass.update({
      where: {
        id: pass.id,
      },

      data: {
        revision: {
          increment: 1,
        },
      },

      select: {
        revision: true,
      },
    });

    const job = await tx.loyaltyWalletSyncJob.upsert({
      where: {
        passId: pass.id,
      },

      create: {
        passId: pass.id,
        targetRevision: updatedPass.revision,
        status: "PENDING",
        nextAttemptAt: now,
      },

      // Preserve the current claim if a worker is processing.
      update: {
        targetRevision: updatedPass.revision,
      },

      select: {
        id: true,
      },
    });

    // Reactivate idle jobs, but never interrupt an active worker.
    await tx.loyaltyWalletSyncJob.updateMany({
      where: {
        id: job.id,

        OR: [
          {
            status: {
              in: ["PENDING", "COMPLETED"],
            },
          },
          {
            status: "FAILED",

            // Uncertain external updates require reconciliation.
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

        lockToken: null,
        lockedAt: null,
      },

      data: {
        status: "PENDING",
        attempts: 0,
        nextAttemptAt: now,

        completedAt: null,
        lastError: null,
      },
    });

    scheduledCount++;
  }

  return {
    scheduledCount,
  };
}
