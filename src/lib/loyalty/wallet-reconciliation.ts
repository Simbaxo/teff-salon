import type { Prisma } from "@/generated/prisma/client";

import {
  LOYALTY_WALLET_LIMITS,
  isLoyaltyWalletSyncEnabled,
} from "./wallet-config";

import { loadLoyaltyWalletSyncData } from "./wallet-sync-data";

import { hashLoyaltyWalletContent } from "./wallet-content";

import { isValidLoyaltyWalletPassId } from "./wallet-security";

type ReconcileWalletPassInput = {
  passId: string;
  now: Date;
};

// Reconcile one pass inside a protected transaction.
// The data loader acquires the program and membership locks.
export async function reconcileLoyaltyWalletPass(
  tx: Prisma.TransactionClient,
  input: ReconcileWalletPassInput,
) {
  const { passId, now } = input;

  if (!isValidLoyaltyWalletPassId(passId)) {
    throw new Error("LOYALTY_WALLET_INVALID_PASS_ID");
  }

  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_WALLET_INVALID_RECONCILIATION_TIMESTAMP");
  }

  if (!isLoyaltyWalletSyncEnabled()) {
    return {
      status: "DISABLED" as const,
    };
  }

  // Recalculate eligibility and detect identity changes.
  const data = await loadLoyaltyWalletSyncData(tx, {
    passId,
    now,
  });

  if (!data) {
    return {
      status: "UNAVAILABLE" as const,
    };
  }

  // Reload after identity validation because the loader
  // may have permanently revoked the pass.
  const pass = await tx.loyaltyWalletPass.findUnique({
    where: {
      id: passId,
    },

    include: {
      syncJob: true,
    },
  });

  if (!pass || pass.revision !== data.pass.revision) {
    throw new Error("LOYALTY_WALLET_RECONCILIATION_CONFLICT");
  }

  // Revocation already creates its own invalidation job.
  if (pass.status === "REVOKED") {
    return {
      status: "REVOKED" as const,
    };
  }

  // Revalidate candidate timing under the membership lock.
  if (pass.nextReconcileAt !== null && pass.nextReconcileAt > now) {
    return {
      status: "NOT_DUE" as const,
    };
  }

  const nextReconcileAt = new Date(
    now.getTime() +
      LOYALTY_WALLET_LIMITS.reconciliationIntervalMinutes * 60_000,
  );

  const reconciliationMetadata = {
    lastReconciledAt: now,
    nextReconcileAt,
  };

  const job = pass.syncJob;

  // Never reset existing claims or retry schedules.
  if (job?.status === "PROCESSING" || job?.status === "PENDING") {
    await tx.loyaltyWalletPass.update({
      where: { id: pass.id },
      data: reconciliationMetadata,
    });

    return {
      status: "ALREADY_SCHEDULED" as const,
    };
  }

  // Failed jobs require an explicit recovery decision.
  // Periodic reconciliation must not create unlimited retries.
  if (job?.status === "FAILED") {
    await tx.loyaltyWalletPass.update({
      where: { id: pass.id },
      data: reconciliationMetadata,
    });

    return {
      status: "RECOVERY_REQUIRED" as const,
    };
  }

  if (
    job &&
    (job.lockToken !== null ||
      job.lockedAt !== null ||
      job.targetRevision !== pass.revision)
  ) {
    throw new Error("LOYALTY_WALLET_INCONSISTENT_SYNC_JOB");
  }

  const currentContentHash = hashLoyaltyWalletContent(data);

  // Matching content alone is insufficient when a newer
  // synchronization revision remains unprocessed.
  if (
    pass.syncedContentHash === currentContentHash &&
    pass.syncedRevision === pass.revision
  ) {
    await tx.loyaltyWalletPass.update({
      where: { id: pass.id },
      data: reconciliationMetadata,
    });

    return {
      status: "UNCHANGED" as const,
    };
  }

  if (pass.revision >= 2_147_483_647) {
    throw new Error("LOYALTY_WALLET_REVISION_LIMIT_REACHED");
  }

  // Schedule only this pass, not every provider
  // associated with the membership.
  const updated = await tx.loyaltyWalletPass.update({
    where: {
      id: pass.id,
    },

    data: {
      ...reconciliationMetadata,

      revision: {
        increment: 1,
      },
    },

    select: {
      revision: true,
    },
  });

  await tx.loyaltyWalletSyncJob.upsert({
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
      status: "PENDING",

      attempts: 0,
      nextAttemptAt: now,

      lockedAt: null,
      lockToken: null,

      completedAt: null,
      lastError: null,
    },
  });

  return {
    status: "SCHEDULED" as const,
    revision: updated.revision,
  };
}
