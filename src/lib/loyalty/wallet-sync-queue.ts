import { randomUUID } from "node:crypto";

import type { Prisma, LoyaltyWalletProvider } from "@/generated/prisma/client";

import {
  LOYALTY_WALLET_LIMITS,
  isLoyaltyWalletProviderEnabled,
  isLoyaltyWalletSyncEnabled,
} from "./wallet-config";

function validateTimestamp(now: Date): void {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_WALLET_INVALID_TIMESTAMP");
  }
}

function pendingJobWhere(now: Date): Prisma.LoyaltyWalletSyncJobWhereInput {
  const providers: LoyaltyWalletProvider[] = (
    ["APPLE", "GOOGLE"] as const
  ).filter(isLoyaltyWalletProviderEnabled);

  return {
    status: "PENDING",

    attempts: {
      lt: LOYALTY_WALLET_LIMITS.maxAttempts,
    },

    OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],

    lockedAt: null,
    lockToken: null,

    pass: {
      provider: {
        in: providers,
      },

      // Revoked passes remain eligible for final redacted updates.
      status: {
        in: ["ACTIVE", "SUSPENDED", "REVOKED"],
      },
    },
  };
}

// Discover eligible synchronization jobs without modifying them.
export async function loadPendingLoyaltyWalletSyncJobs(
  tx: Prisma.TransactionClient,
  now: Date,
) {
  validateTimestamp(now);

  if (!isLoyaltyWalletSyncEnabled()) {
    return [];
  }

  return tx.loyaltyWalletSyncJob.findMany({
    where: pendingJobWhere(now),

    select: {
      id: true,
      passId: true,
      targetRevision: true,
    },

    orderBy: [{ nextAttemptAt: "asc" }, { createdAt: "asc" }, { id: "asc" }],

    take: LOYALTY_WALLET_LIMITS.batchSize,
  });
}

// Claim a single job atomically.
// External provider requests must occur after this transaction commits.
export async function claimLoyaltyWalletSyncJob(
  tx: Prisma.TransactionClient,
  input: {
    jobId: string;
    now: Date;
  },
) {
  const { jobId, now } = input;

  validateTimestamp(now);

  if (!isLoyaltyWalletSyncEnabled()) {
    return null;
  }

  const candidate = await tx.loyaltyWalletSyncJob.findFirst({
    where: {
      ...pendingJobWhere(now),
      id: jobId,
    },

    select: {
      id: true,
      attempts: true,
      targetRevision: true,
    },
  });

  if (!candidate) {
    return null;
  }

  const lockToken = randomUUID();

  const claimed = await tx.loyaltyWalletSyncJob.updateMany({
    where: {
      ...pendingJobWhere(now),

      id: candidate.id,
      attempts: candidate.attempts,
      targetRevision: candidate.targetRevision,
    },

    data: {
      status: "PROCESSING",

      attempts: {
        increment: 1,
      },

      lockedAt: now,
      lockToken,

      nextAttemptAt: null,
      completedAt: null,
      lastError: null,
    },
  });

  if (claimed.count !== 1) {
    return null;
  }

  const job = await tx.loyaltyWalletSyncJob.findFirst({
    where: {
      id: candidate.id,
      status: "PROCESSING",
      lockToken,
    },

    include: {
      pass: true,
    },
  });

  if (!job) {
    throw new Error("LOYALTY_WALLET_SYNC_CLAIM_CONFLICT");
  }

  return {
    job,

    // Preserve the revision originally claimed by this worker.
    claimedRevision: candidate.targetRevision,
  };
}
