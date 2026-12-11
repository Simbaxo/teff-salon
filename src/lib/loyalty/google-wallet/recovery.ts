import type { Prisma } from "@/generated/prisma/client";
import { hashLoyaltyWalletContent } from "../wallet-content";
import { loadLoyaltyWalletSyncData } from "../wallet-sync-data";
import type { GoogleWalletApiResult } from "./api-client";
import {
  buildLoyaltyGoogleWalletObjectId,
  type LoyaltyGoogleWalletConfig,
} from "./config";

type ConfirmGoogleWalletRedactionInput = {
  config: LoyaltyGoogleWalletConfig;
  passId: string;
  observedRevision: number;
  observedJobUpdatedAt: Date;
  remote: GoogleWalletApiResult;
  now: Date;
};

// Call with a fresh Google readback and a protected local transaction.
export async function confirmLoyaltyGoogleWalletRedaction(
  tx: Prisma.TransactionClient,
  input: ConfirmGoogleWalletRedactionInput,
): Promise<"COMPLETED" | "REMOTE_NOT_REDACTED" | "LOCAL_STATE_CHANGED"> {
  const {
    config,
    passId,
    observedRevision,
    observedJobUpdatedAt,
    remote,
    now,
  } = input;
  const externalId = buildLoyaltyGoogleWalletObjectId(config, passId);

  if (
    remote.status !== "OK" ||
    remote.id !== externalId ||
    remote.classId !== config.classId ||
    remote.objectSummary?.state !== "INACTIVE" ||
    remote.objectSummary.hasMemberFields
  ) {
    return "REMOTE_NOT_REDACTED";
  }

  // Reload the authoritative pass under the program and membership locks.
  const data = await loadLoyaltyWalletSyncData(tx, { passId, now });

  if (
    !data ||
    data.status !== "UNAVAILABLE" ||
    data.pass.provider !== "GOOGLE" ||
    data.pass.status !== "REVOKED" ||
    data.pass.externalId !== externalId ||
    data.pass.revision !== observedRevision
  ) {
    return "LOCAL_STATE_CHANGED";
  }

  const updated = await tx.loyaltyWalletSyncJob.updateMany({
    where: {
      passId,
      status: "FAILED",
      targetRevision: observedRevision,
      updatedAt: observedJobUpdatedAt,
      lockToken: null,
      lockedAt: null,
      lastError: { in: ["PROVIDER_OUTCOME_UNCERTAIN", "PROCESSING_TIMEOUT"] },
    },
    data: {
      status: "COMPLETED",
      nextAttemptAt: null,
      completedAt: now,
      lastError: null,
    },
  });

  if (updated.count !== 1) {
    return "LOCAL_STATE_CHANGED";
  }

  await tx.loyaltyWalletPass.update({
    where: { id: passId },
    data: {
      syncedRevision: observedRevision,
      syncedContentHash: hashLoyaltyWalletContent(data),
      lastSyncedAt: now,
      lastError: null,
    },
  });

  return "COMPLETED";
}
