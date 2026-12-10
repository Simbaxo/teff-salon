import type { Prisma } from "@/generated/prisma/client";

import { LOYALTY_WALLET_LIMITS } from "./wallet-config";
import { isValidLoyaltyWalletPassId } from "./wallet-security";
import { isValidLoyaltyWalletContentHash } from "./wallet-content";

export const LOYALTY_WALLET_SYNC_FAILURE_REASONS = [
  "PROVIDER_RATE_LIMITED",
  "PROVIDER_TEMPORARY_ERROR",
  "PROVIDER_REJECTED",
  "CONFIGURATION_ERROR",
  "PROVIDER_OUTCOME_UNCERTAIN",
  "PROCESSING_TIMEOUT",
] as const;

export type LoyaltyWalletSyncFailureReason =
  (typeof LOYALTY_WALLET_SYNC_FAILURE_REASONS)[number];

export type LoyaltyWalletSyncResult =
  | {
      success: true;
    }
  | {
      success: false;
      reason: LoyaltyWalletSyncFailureReason;
      retryable: boolean;
    }
  | {
      success: false;
      reason: "APPLE_PUSH_CONTINUATION";
    };

type RecordWalletSyncOutcomeInput = {
  jobId: string;
  lockToken: string;
  claimedRevision: number;
  contentHash: string | null;
  result: LoyaltyWalletSyncResult;
  now: Date;
};

const retryableReasons = new Set<LoyaltyWalletSyncFailureReason>([
  "PROVIDER_RATE_LIMITED",
  "PROVIDER_TEMPORARY_ERROR",
]);

// The caller must hold the program and membership locks
// and supply a protected database transaction.
export async function recordLoyaltyWalletSyncOutcome(
  tx: Prisma.TransactionClient,
  input: RecordWalletSyncOutcomeInput,
) {
  const { jobId, lockToken, claimedRevision, contentHash, result, now } = input;

  // Successful synchronization requires a valid content hash.
  if (
    (result.success || contentHash !== null) &&
    !isValidLoyaltyWalletContentHash(contentHash)
  ) {
    throw new Error("LOYALTY_WALLET_INVALID_CONTENT_HASH");
  }

  if (
    !isValidLoyaltyWalletPassId(jobId) ||
    !isValidLoyaltyWalletPassId(lockToken) ||
    !Number.isSafeInteger(claimedRevision) ||
    claimedRevision < 1 ||
    claimedRevision > 2_147_483_647 ||
    !(now instanceof Date) ||
    !Number.isFinite(now.getTime())
  ) {
    throw new Error("LOYALTY_WALLET_INVALID_SYNC_OUTCOME");
  }

  const current = await tx.loyaltyWalletSyncJob.findFirst({
    where: {
      id: jobId,
      status: "PROCESSING",
      lockToken,
      lockedAt: {
        lte: now,
      },
    },

    include: {
      pass: true,
    },
  });

  if (!current) {
    return {
      status: "CLAIM_LOST" as const,
    };
  }

  if (
    current.targetRevision !== current.pass.revision ||
    claimedRevision > current.targetRevision ||
    claimedRevision < current.pass.syncedRevision
  ) {
    throw new Error("LOYALTY_WALLET_INVALID_SYNC_REVISION");
  }

  const claimWhere: Prisma.LoyaltyWalletSyncJobWhereInput = {
    id: current.id,
    status: "PROCESSING",
    lockToken,
    targetRevision: current.targetRevision,
  };

  const newerRevisionPending = current.targetRevision > claimedRevision;

  if (result.success) {
    // A successful older revision must not complete a newer job.
    const updated = await tx.loyaltyWalletSyncJob.updateMany({
      where: claimWhere,

      data: {
        status: newerRevisionPending ? "PENDING" : "COMPLETED",

        attempts: newerRevisionPending ? 0 : current.attempts,

        nextAttemptAt: newerRevisionPending ? now : null,

        lockedAt: null,
        lockToken: null,

        completedAt: newerRevisionPending ? null : now,
        lastError: null,
        applePushCursor: null,
        applePushRevision: null,
      },
    });

    if (updated.count !== 1) {
      return {
        status: "CLAIM_LOST" as const,
      };
    }

    // Record only the revision actually processed.
    const updatedPass = await tx.loyaltyWalletPass.updateMany({
      where: {
        id: current.passId,
        revision: current.pass.revision,
        syncedRevision: current.pass.syncedRevision,
      },

      data: {
        syncedRevision: claimedRevision,
        syncedContentHash: contentHash,
        lastSyncedAt: now,
        lastError: null,
      },
    });

    if (updatedPass.count !== 1) {
      throw new Error("LOYALTY_WALLET_SYNC_REVISION_CONFLICT");
    }

    return {
      status: newerRevisionPending
        ? ("NEWER_REVISION_PENDING" as const)
        : ("COMPLETED" as const),
    };
  }

  if (result.reason === "APPLE_PUSH_CONTINUATION") {
    if (
      current.pass.provider !== "APPLE" ||
      (!newerRevisionPending &&
        (current.applePushRevision !== claimedRevision ||
          current.applePushCursor === null))
    ) {
      throw new Error("LOYALTY_WALLET_INVALID_PUSH_CONTINUATION");
    }

    const updated = await tx.loyaltyWalletSyncJob.updateMany({
      where: claimWhere,
      data: {
        status: "PENDING",
        attempts: newerRevisionPending ? 0 : Math.max(0, current.attempts - 1),
        nextAttemptAt: now,
        lockedAt: null,
        lockToken: null,
        completedAt: null,
        lastError: null,
        ...(newerRevisionPending
          ? { applePushCursor: null, applePushRevision: null }
          : {}),
      },
    });

    if (updated.count !== 1) {
      return { status: "CLAIM_LOST" as const };
    }

    return {
      status: newerRevisionPending
        ? ("NEWER_REVISION_PENDING" as const)
        : ("CONTINUED" as const),
    };
  }

  // Persist only recognized, sanitized failure reasons.// Persist only recognized, sanitized failure reasons.
  const reason = LOYALTY_WALLET_SYNC_FAILURE_REASONS.includes(result.reason)
    ? result.reason
    : "PROVIDER_OUTCOME_UNCERTAIN";

  const canRetry =
    result.retryable === true &&
    retryableReasons.has(reason) &&
    current.attempts < LOYALTY_WALLET_LIMITS.maxAttempts;

  const retryDelays = LOYALTY_WALLET_LIMITS.retryDelayMinutes;

  const defaultDelayMinutes =
    retryDelays[
      Math.min(Math.max(current.attempts - 1, 0), retryDelays.length - 1)
    ];

  // Wait at least 15 minutes after a temporary APNs provider failure.
  const delayMinutes =
    current.pass.provider === "APPLE" && reason === "PROVIDER_TEMPORARY_ERROR"
      ? Math.max(defaultDelayMinutes, 15)
      : defaultDelayMinutes;

  const nextAttemptAt = canRetry
    ? new Date(now.getTime() + delayMinutes * 60_000)
    : null;

  // Uncertain provider outcomes require reconciliation,
  // even when a newer revision is waiting.
  const updated = await tx.loyaltyWalletSyncJob.updateMany({
    where: claimWhere,

    data: {
      status: canRetry ? "PENDING" : "FAILED",

      nextAttemptAt,

      lockedAt: null,
      lockToken: null,

      completedAt: null,
      lastError: reason,
    },
  });

  if (updated.count !== 1) {
    return {
      status: "CLAIM_LOST" as const,
    };
  }

  await tx.loyaltyWalletPass.update({
    where: {
      id: current.passId,
    },

    data: {
      lastError: reason,
    },
  });

  return {
    status: canRetry ? ("RETRY_SCHEDULED" as const) : ("FAILED" as const),

    nextAttemptAt,
  };
}
