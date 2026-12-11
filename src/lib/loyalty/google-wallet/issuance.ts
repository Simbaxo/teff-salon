import type { Prisma } from "@/generated/prisma/client";
import { isLoyaltyWalletSyncEnabled } from "../wallet-config";
import { hashLoyaltyWalletContent } from "../wallet-content";
import { getOrCreateLoyaltyWalletPass } from "../wallet-pass-repository";
import { loadLoyaltyWalletSyncData } from "../wallet-sync-data";
import {
  buildLoyaltyGoogleWalletObjectId,
  type LoyaltyGoogleWalletConfig,
} from "./config";

type GoogleWalletIssuanceInput = {
  config: LoyaltyGoogleWalletConfig;
  token: string;
  now: Date;
};

type GoogleWalletIssuanceResult =
  | { status: "READY"; passId: string }
  | { status: "PENDING" }
  | { status: "UNAVAILABLE" };

// Run inside the caller's transaction. Google writes go through the sync worker.
export async function prepareLoyaltyGoogleWalletIssuance(
  tx: Prisma.TransactionClient,
  input: GoogleWalletIssuanceInput,
): Promise<GoogleWalletIssuanceResult> {
  const { config, token, now } = input;

  if (!isLoyaltyWalletSyncEnabled()) {
    return { status: "UNAVAILABLE" };
  }

  const issued = await getOrCreateLoyaltyWalletPass(tx, {
    token,
    provider: "GOOGLE",
    now,
  });

  if (!issued) {
    return { status: "UNAVAILABLE" };
  }

  const data = await loadLoyaltyWalletSyncData(tx, {
    passId: issued.pass.id,
    now,
  });

  if (
    !data ||
    data.status !== "AVAILABLE" ||
    data.pass.provider !== "GOOGLE" ||
    data.pass.status !== "ACTIVE"
  ) {
    return { status: "UNAVAILABLE" };
  }

  const { id: passId, revision } = data.pass;
  const externalId = buildLoyaltyGoogleWalletObjectId(config, passId);
  const pass = await tx.loyaltyWalletPass.findUniqueOrThrow({
    where: { id: passId },
    select: {
      externalId: true,
      syncedRevision: true,
      syncedContentHash: true,
      syncJob: {
        select: { id: true, status: true, targetRevision: true },
      },
    },
  });

  if (pass.externalId !== null && pass.externalId !== externalId) {
    return { status: "UNAVAILABLE" };
  }

  const job = pass.syncJob;

  if (
    job?.status === "COMPLETED" &&
    job.targetRevision === revision &&
    pass.externalId === externalId &&
    pass.syncedRevision === revision &&
    pass.syncedContentHash === hashLoyaltyWalletContent(data)
  ) {
    return { status: "READY", passId };
  }

  if (!job) {
    await tx.loyaltyWalletSyncJob.create({
      data: { passId, targetRevision: revision, nextAttemptAt: now },
    });
    return { status: "PENDING" };
  }

  // Failed jobs can include a Google write whose outcome is still unknown.
  if (job.status === "FAILED" || job.targetRevision !== revision) {
    return { status: "UNAVAILABLE" };
  }

  if (job.status === "COMPLETED") {
    // Time-based changes, such as expiration, can change the content hash.
    await tx.loyaltyWalletSyncJob.update({
      where: { id: job.id },
      data: {
        status: "PENDING",
        attempts: 0,
        nextAttemptAt: now,
        completedAt: null,
        lastError: null,
      },
    });
  }

  return { status: "PENDING" };
}
