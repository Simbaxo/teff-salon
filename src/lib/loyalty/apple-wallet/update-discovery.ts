import type { Prisma } from "@/generated/prisma/client";

import { isLoyaltyWalletProviderEnabled } from "../wallet-config";
import { parseAppleWalletUpdateTag } from "./update-tags";
import { isConfiguredAppleWalletPassType } from "./web-service-auth";
import { isValidAppleWalletDeviceIdentifier } from "./web-service-validation";

type AppleWalletDiscoveryInput = {
  deviceLibraryIdentifier: string;
  passTypeIdentifier: string;
  passesUpdatedSince: string | null;
};

type AppleWalletDiscoveryResult =
  | {
      status: "UPDATED";
      serialNumbers: string[];
      lastUpdated: string;
    }
  | { status: "NO_UPDATES" }
  | { status: "INVALID_REQUEST" }
  | { status: "DISABLED" };

// The caller must supply a RepeatableRead transaction so the counter
// and registrations are read from the same committed snapshot.
export async function discoverLoyaltyAppleWalletUpdates(
  tx: Prisma.TransactionClient,
  input: AppleWalletDiscoveryInput,
): Promise<AppleWalletDiscoveryResult> {
  const { deviceLibraryIdentifier, passTypeIdentifier, passesUpdatedSince } =
    input;

  if (!isLoyaltyWalletProviderEnabled("APPLE")) {
    return { status: "DISABLED" };
  }

  if (
    !isValidAppleWalletDeviceIdentifier(deviceLibraryIdentifier) ||
    !isConfiguredAppleWalletPassType(passTypeIdentifier)
  ) {
    return { status: "INVALID_REQUEST" };
  }

  const cursor =
    passesUpdatedSince === null
      ? null
      : parseAppleWalletUpdateTag(passesUpdatedSince);

  if (passesUpdatedSince !== null && cursor === null) {
    return { status: "INVALID_REQUEST" };
  }

  const counter = await tx.loyaltyWalletAppleUpdateCounter.findUnique({
    where: { id: 1 },
    select: { lastTag: true },
  });

  if (!counter || counter.lastTag < BigInt(0)) {
    throw new Error("LOYALTY_APPLE_WALLET_UPDATE_COUNTER_UNAVAILABLE");
  }

  // A cursor ahead of the counter triggers a full refresh for this device.
  const effectiveCursor =
    cursor !== null && cursor > counter.lastTag ? null : cursor;

  const registrations = await tx.loyaltyWalletAppleRegistration.findMany({
    where: {
      device: { deviceLibraryIdentifier },
      pass: { provider: "APPLE" },
      ...(effectiveCursor === null
        ? {}
        : {
            OR: [
              { registrationUpdateTag: { gt: effectiveCursor } },
              { pass: { appleUpdateTag: { gt: effectiveCursor } } },
            ],
          }),
    },
    select: {
      registrationUpdateTag: true,
      pass: {
        select: {
          id: true,
          appleUpdateTag: true,
        },
      },
    },
    orderBy: { passId: "asc" },
  });

  if (registrations.length === 0) {
    return { status: "NO_UPDATES" };
  }

  // Reject inconsistent tags before advancing the device's cursor.
  for (const registration of registrations) {
    const tags = [
      registration.registrationUpdateTag,
      registration.pass.appleUpdateTag,
    ];

    for (const tag of tags) {
      if (tag !== null && (tag < BigInt(1) || tag > counter.lastTag)) {
        throw new Error("LOYALTY_APPLE_WALLET_INCONSISTENT_UPDATE_TAG");
      }
    }
  }

  return {
    status: "UPDATED",
    serialNumbers: registrations.map((registration) => registration.pass.id),
    lastUpdated: counter.lastTag.toString(),
  };
}
