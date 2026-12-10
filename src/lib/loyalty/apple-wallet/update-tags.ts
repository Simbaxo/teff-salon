import type { Prisma } from "@/generated/prisma/client";

import { isLoyaltyWalletProviderEnabled } from "../wallet-config";
import { isValidLoyaltyWalletPassId } from "../wallet-security";

const APPLE_UPDATE_COUNTER_ID = 1;

const MAX_APPLE_UPDATE_TAG = BigInt("9223372036854775807");

// Parse Apple's previously received update cursor.
// Keep BigInt values out of JSON responses.
export function parseAppleWalletUpdateTag(value: string | null): bigint | null {
  if (typeof value !== "string" || !/^(0|[1-9]\d{0,18})$/.test(value)) {
    return null;
  }

  const tag = BigInt(value);

  if (tag < BigInt(0) || tag > MAX_APPLE_UPDATE_TAG) {
    return null;
  }

  return tag;
}

// Allocate a globally ordered tag inside the caller's
// ReadCommitted transaction.
//
// PostgreSQL holds the counter row lock until commit.
// Never acquire additional membership or device locks
// after allocating a global update tag.
export async function allocateAppleWalletUpdateTag(
  tx: Prisma.TransactionClient,
): Promise<bigint> {
  if (!isLoyaltyWalletProviderEnabled("APPLE")) {
    throw new Error("LOYALTY_APPLE_WALLET_DISABLED");
  }

  const rows = await tx.$queryRaw<{ lastTag: bigint }[]>`
    UPDATE "LoyaltyWalletAppleUpdateCounter"
    SET
      "lastTag" = "lastTag" + 1,
      "updatedAt" = CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
    WHERE "id" = ${APPLE_UPDATE_COUNTER_ID}
      AND "lastTag" < ${MAX_APPLE_UPDATE_TAG}
    RETURNING "lastTag"
  `;

  const tag = rows[0]?.lastTag;

  if (
    rows.length !== 1 ||
    typeof tag !== "bigint" ||
    tag < BigInt(1) ||
    tag > MAX_APPLE_UPDATE_TAG
  ) {
    throw new Error("LOYALTY_APPLE_WALLET_UPDATE_COUNTER_UNAVAILABLE");
  }

  return tag;
}

type PublishAppleWalletRevisionInput = {
  passId: string;
  revision: number;
};

// Publish an Apple pass revision before sending APNs.
//
// The caller must already hold the program and membership
// locks and supply a ReadCommitted transaction.
//
// Repeated publication of the same revision is idempotent.
export async function publishAppleWalletPassRevision(
  tx: Prisma.TransactionClient,
  input: PublishAppleWalletRevisionInput,
) {
  const { passId, revision } = input;

  if (!isLoyaltyWalletProviderEnabled("APPLE")) {
    return {
      status: "DISABLED" as const,
    };
  }

  if (
    !isValidLoyaltyWalletPassId(passId) ||
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    revision > 2_147_483_647
  ) {
    throw new Error("LOYALTY_APPLE_WALLET_INVALID_PUBLICATION");
  }

  const pass = await tx.loyaltyWalletPass.findUnique({
    where: {
      id: passId,
    },

    select: {
      provider: true,
      revision: true,
      appleUpdateTag: true,
      applePublishedRevision: true,
    },
  });

  if (!pass || pass.provider !== "APPLE") {
    return {
      status: "NOT_FOUND" as const,
    };
  }

  // Never publish a stale worker snapshot.
  if (pass.revision !== revision) {
    return {
      status: "REVISION_CHANGED" as const,
    };
  }

  if (
    pass.applePublishedRevision > pass.revision ||
    (pass.applePublishedRevision === 0 && pass.appleUpdateTag !== null) ||
    (pass.applePublishedRevision > 0 &&
      (pass.appleUpdateTag === null || pass.appleUpdateTag < BigInt(1)))
  ) {
    throw new Error("LOYALTY_APPLE_WALLET_INCONSISTENT_PUBLICATION");
  }

  if (pass.applePublishedRevision === revision) {
    return {
      status: "ALREADY_PUBLISHED" as const,
      updateTag: pass.appleUpdateTag!.toString(),
      revision,
    };
  }

  // Allocate the tag and publish the pass atomically.
  const updateTag = await allocateAppleWalletUpdateTag(tx);

  const updated = await tx.loyaltyWalletPass.updateMany({
    where: {
      id: passId,
      provider: "APPLE",
      revision,
      applePublishedRevision: pass.applePublishedRevision,
    },

    data: {
      appleUpdateTag: updateTag,
      applePublishedRevision: revision,
    },
  });

  if (updated.count !== 1) {
    throw new Error("LOYALTY_APPLE_WALLET_PUBLICATION_CONFLICT");
  }

  return {
    status: "PUBLISHED" as const,
    updateTag: updateTag.toString(),
    revision,
  };
}
