import type { Prisma } from "@/generated/prisma/client";
import { allocateAppleWalletUpdateTag } from "./update-tags";
import { authenticateLoyaltyAppleWalletPass } from "./web-service-auth";
import {
  isValidAppleWalletDeviceIdentifier,
  isValidAppleWalletPushToken,
} from "./web-service-validation";

type AppleWalletRegistrationInput = {
  authorization: string | null;
  passTypeIdentifier: string;
  serialNumber: string;
  deviceLibraryIdentifier: string;
  pushToken: string;
};

type AppleWalletRegistrationResult =
  | { status: "CREATED" }
  | { status: "ALREADY_REGISTERED" }
  | { status: "UNAUTHORIZED" }
  | { status: "INVALID_REQUEST" };

// Serialize mutations involving the same Apple device.
//
// Required lock order:
// 1. Loyalty program.
// 2. Loyalty membership.
// 3. Apple device.
async function lockAppleWalletDevice(
  tx: Prisma.TransactionClient,
  deviceLibraryIdentifier: string,
): Promise<void> {
  if (!isValidAppleWalletDeviceIdentifier(deviceLibraryIdentifier)) {
    throw new Error("LOYALTY_APPLE_WALLET_INVALID_DEVICE_IDENTIFIER");
  }

  await tx.$queryRaw`
    SELECT pg_advisory_xact_lock(
      hashtext('teff-apple-wallet-device'),
      hashtext(${deviceLibraryIdentifier})
    )::text
  `;
}

// Register an installed Apple Wallet pass.
//
// The caller must supply a ReadCommitted transaction.
// Authenticate before creating or modifying device records.
export async function registerLoyaltyAppleWalletDevice(
  tx: Prisma.TransactionClient,
  input: AppleWalletRegistrationInput,
): Promise<AppleWalletRegistrationResult> {
  const { deviceLibraryIdentifier, pushToken } = input;

  if (
    !isValidAppleWalletDeviceIdentifier(deviceLibraryIdentifier) ||
    !isValidAppleWalletPushToken(pushToken)
  ) {
    return {
      status: "INVALID_REQUEST",
    };
  }

  const pass = await authenticateLoyaltyAppleWalletPass(tx, {
    authorization: input.authorization,
    passTypeIdentifier: input.passTypeIdentifier,
    serialNumber: input.serialNumber,
  });

  if (!pass) {
    return {
      status: "UNAUTHORIZED",
    };
  }

  // Different passes can be registered on the same device.
  // Serialize device changes across membership transactions.
  await lockAppleWalletDevice(tx, deviceLibraryIdentifier);

  let device = await tx.loyaltyWalletAppleDevice.findUnique({
    where: {
      deviceLibraryIdentifier,
    },

    select: {
      id: true,
      pushToken: true,
    },
  });

  if (!device) {
    device = await tx.loyaltyWalletAppleDevice.create({
      data: {
        deviceLibraryIdentifier,
        pushToken,
      },

      select: {
        id: true,
        pushToken: true,
      },
    });
  } else if (device.pushToken !== pushToken) {
    // Apple may supply a replacement push token.
    // Preserve the device and all existing registrations.
    device = await tx.loyaltyWalletAppleDevice.update({
      where: {
        id: device.id,
      },

      data: {
        pushToken,
      },

      select: {
        id: true,
        pushToken: true,
      },
    });
  }

  const existingRegistration =
    await tx.loyaltyWalletAppleRegistration.findUnique({
      where: {
        deviceId_passId: {
          deviceId: device.id,
          passId: pass.id,
        },
      },

      select: {
        deviceId: true,
      },
    });

  // Repeated registrations are successful and idempotent.
  if (existingRegistration) {
    return {
      status: "ALREADY_REGISTERED",
    };
  }

  // Allocate a fresh global tag so the device discovers
  // this registration even if its existing cursor is newer
  // than the pass's last published update.
  const registrationUpdateTag = await allocateAppleWalletUpdateTag(tx);

  await tx.loyaltyWalletAppleRegistration.create({
    data: {
      deviceId: device.id,
      passId: pass.id,
      registrationUpdateTag,
    },
  });

  return {
    status: "CREATED",
  };
}

type AppleWalletUnregistrationInput = {
  authorization: string | null;
  passTypeIdentifier: string;
  serialNumber: string;
  deviceLibraryIdentifier: string;
};

type AppleWalletUnregistrationResult =
  | { status: "UNREGISTERED" }
  | { status: "UNAUTHORIZED" }
  | { status: "INVALID_REQUEST" };

// Remove a device's registration for a specific pass.
//
// The caller must supply a ReadCommitted transaction.
// Removing a pass from Wallet must never modify
// membership status, stamps or available rewards.
export async function unregisterLoyaltyAppleWalletDevice(
  tx: Prisma.TransactionClient,
  input: AppleWalletUnregistrationInput,
): Promise<AppleWalletUnregistrationResult> {
  const { deviceLibraryIdentifier } = input;

  if (!isValidAppleWalletDeviceIdentifier(deviceLibraryIdentifier)) {
    return {
      status: "INVALID_REQUEST",
    };
  }

  const pass = await authenticateLoyaltyAppleWalletPass(tx, {
    authorization: input.authorization,
    passTypeIdentifier: input.passTypeIdentifier,
    serialNumber: input.serialNumber,
  });

  if (!pass) {
    return {
      status: "UNAUTHORIZED",
    };
  }

  // Preserve the same lock order used by registration:
  // program, membership, then device.
  await lockAppleWalletDevice(tx, deviceLibraryIdentifier);

  const device = await tx.loyaltyWalletAppleDevice.findUnique({
    where: {
      deviceLibraryIdentifier,
    },

    select: {
      id: true,
    },
  });

  // Repeated unregistration requests are idempotent.
  if (!device) {
    return {
      status: "UNREGISTERED",
    };
  }

  // Remove only the authenticated pass registration.
  const removed = await tx.loyaltyWalletAppleRegistration.deleteMany({
    where: {
      deviceId: device.id,
      passId: pass.id,
    },
  });

  // Delete the device only when its final registration
  // has been removed. Preserve all other installed passes.
  if (removed.count > 0) {
    await tx.loyaltyWalletAppleDevice.deleteMany({
      where: {
        id: device.id,
        registrations: {
          none: {},
        },
      },
    });
  }

  return {
    status: "UNREGISTERED",
  };
}
