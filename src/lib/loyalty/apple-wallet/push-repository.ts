import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import {
  isLoyaltyWalletProviderEnabled,
  isLoyaltyWalletSyncEnabled,
} from "../wallet-config";
import { hashLoyaltyWalletContent } from "../wallet-content";
import { loadLoyaltyWalletSyncData } from "../wallet-sync-data";
import { publishAppleWalletPassRevision } from "./update-tags";

const PUSH_TARGET_PAGE_SIZE = 25;

type PrepareAppleWalletPushInput = {
  jobId: string;
  lockToken: string;
  passId: string;
  revision: number;
  contentHash: string;
};

type PrepareAppleWalletPushResult =
  | { status: "READY"; afterDeviceId: string | null }
  | {
      status: "DISABLED" | "CLAIM_LOST" | "STALE_SNAPSHOT" | "PASS_UNAVAILABLE";
    };

// Run in a ReadCommitted transaction and commit before opening APNs.
export async function prepareLoyaltyAppleWalletPush(
  tx: Prisma.TransactionClient,
  input: PrepareAppleWalletPushInput,
): Promise<PrepareAppleWalletPushResult> {
  if (
    !isLoyaltyWalletProviderEnabled("APPLE") ||
    !isLoyaltyWalletSyncEnabled()
  ) {
    return { status: "DISABLED" };
  }

  // The shared loader acquires the program and membership locks.
  const data = await loadLoyaltyWalletSyncData(tx, {
    passId: input.passId,
    now: new Date(),
  });

  if (!data || data.pass.provider !== "APPLE") {
    return { status: "PASS_UNAVAILABLE" };
  }

  const claim = await tx.loyaltyWalletSyncJob.findFirst({
    where: {
      id: input.jobId,
      passId: input.passId,
      status: "PROCESSING",
      lockToken: input.lockToken,
    },
    select: {
      targetRevision: true,
      applePushCursor: true,
      applePushRevision: true,
    },
  });

  if (!claim) {
    return { status: "CLAIM_LOST" };
  }

  if (
    claim.targetRevision !== input.revision ||
    data.pass.revision !== input.revision ||
    hashLoyaltyWalletContent(data) !== input.contentHash
  ) {
    return { status: "STALE_SNAPSHOT" };
  }

  const publication = await publishAppleWalletPassRevision(tx, {
    passId: input.passId,
    revision: input.revision,
  });

  switch (publication.status) {
    case "PUBLISHED":
    case "ALREADY_PUBLISHED":
      return {
        status: "READY",
        afterDeviceId:
          claim.applePushRevision === input.revision
            ? claim.applePushCursor
            : null,
      };
    case "REVISION_CHANGED":
      return { status: "STALE_SNAPSHOT" };
    case "NOT_FOUND":
      return { status: "PASS_UNAVAILABLE" };
    case "DISABLED":
      return { status: "DISABLED" };
  }
}

// Read targets after publication commits. Keyset pagination still works
// if a registration from the previous page has since been removed.
export async function listLoyaltyAppleWalletPushTargets(
  prisma: PrismaClient,
  passId: string,
  afterDeviceId: string | null,
) {
  const rows = await prisma.loyaltyWalletAppleRegistration.findMany({
    where: {
      passId,
      pass: { provider: "APPLE" },
      ...(afterDeviceId === null ? {} : { deviceId: { gt: afterDeviceId } }),
    },
    orderBy: { deviceId: "asc" },
    take: PUSH_TARGET_PAGE_SIZE + 1,
    select: {
      deviceId: true,
      device: {
        select: {
          deviceLibraryIdentifier: true,
          pushToken: true,
          updatedAt: true,
        },
      },
    },
  });

  return {
    targets: rows.slice(0, PUSH_TARGET_PAGE_SIZE),
    hasMore: rows.length > PUSH_TARGET_PAGE_SIZE,
  };
}

type SaveAppleWalletPushCheckpointInput = Omit<
  PrepareAppleWalletPushInput,
  "contentHash"
> & {
  afterDeviceId: string;
};

export async function saveLoyaltyAppleWalletPushCheckpoint(
  prisma: PrismaClient,
  input: SaveAppleWalletPushCheckpointInput,
): Promise<void> {
  await prisma.loyaltyWalletSyncJob.updateMany({
    where: {
      id: input.jobId,
      passId: input.passId,
      status: "PROCESSING",
      lockToken: input.lockToken,
      targetRevision: input.revision,
      pass: { provider: "APPLE", revision: input.revision },
    },
    data: {
      applePushCursor: input.afterDeviceId,
      applePushRevision: input.revision,
    },
  });
}
