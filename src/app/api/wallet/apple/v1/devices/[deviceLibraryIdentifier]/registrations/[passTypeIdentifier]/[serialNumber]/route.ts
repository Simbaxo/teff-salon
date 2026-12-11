import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { isLoyaltyWalletProviderEnabled } from "@/lib/loyalty/wallet-config";
import {
  registerLoyaltyAppleWalletDevice,
  unregisterLoyaltyAppleWalletDevice,
} from "@/lib/loyalty/apple-wallet/device-repository";
import {
  isConfiguredAppleWalletPassType,
  parseAppleWalletAuthorization,
} from "@/lib/loyalty/apple-wallet/web-service-auth";
import { limitAppleWalletWebServiceRequest } from "@/lib/loyalty/apple-wallet/web-service-rate-limit";
import {
  isValidAppleWalletDeviceIdentifier,
  readAppleWalletRegistrationBody,
} from "@/lib/loyalty/apple-wallet/web-service-validation";
import { isValidLoyaltyWalletPassId } from "@/lib/loyalty/wallet-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const transactionOptions = {
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
  maxWait: 5000,
  timeout: 10000,
};

type RegistrationRouteContext = {
  params: Promise<{
    deviceLibraryIdentifier: string;
    passTypeIdentifier: string;
    serialNumber: string;
  }>;
};

// Apple expects HTTP status codes for registration
// and unregistration rather than application JSON.
function respond(status: number): Response {
  return new Response(null, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

// Validate the protocol identifiers before database access.
function validateRequest(
  request: Request,
  params: Awaited<RegistrationRouteContext["params"]>,
): number | null {
  if (!isValidAppleWalletDeviceIdentifier(params.deviceLibraryIdentifier)) {
    return 400;
  }

  if (
    !isConfiguredAppleWalletPassType(params.passTypeIdentifier) ||
    !isValidLoyaltyWalletPassId(params.serialNumber) ||
    !parseAppleWalletAuthorization(request.headers.get("authorization"))
  ) {
    return 401;
  }

  return null;
}

// Register an Apple device for pass update notifications.
export async function POST(
  request: Request,
  context: RegistrationRouteContext,
) {
  if (!isLoyaltyWalletProviderEnabled("APPLE")) {
    return respond(503);
  }

  try {
    const params = await context.params;

    const validationStatus = validateRequest(request, params);

    if (validationStatus !== null) {
      return respond(validationStatus);
    }

    const rateLimited = await limitAppleWalletWebServiceRequest(request);
    if (rateLimited) {
      return rateLimited;
    }

    const payload = await readAppleWalletRegistrationBody(request);

    if (!payload) {
      return respond(400);
    }

    const result = await prisma.$transaction(
      (tx) =>
        registerLoyaltyAppleWalletDevice(tx, {
          authorization: request.headers.get("authorization"),

          deviceLibraryIdentifier: params.deviceLibraryIdentifier,

          passTypeIdentifier: params.passTypeIdentifier,

          serialNumber: params.serialNumber,

          pushToken: payload.pushToken,
        }),
      transactionOptions,
    );

    switch (result.status) {
      case "CREATED":
        return respond(201);

      case "ALREADY_REGISTERED":
        return respond(200);

      case "UNAUTHORIZED":
        return respond(401);

      case "INVALID_REQUEST":
        return respond(400);
    }
  } catch {
    // Never log device identifiers, authorization
    // tokens, push tokens or request bodies.
    console.warn("TEFF Rewards: Apple Wallet registration failed.");

    return respond(503);
  }
}

// Remove a specific pass registration from an Apple device.
export async function DELETE(
  request: Request,
  context: RegistrationRouteContext,
) {
  if (!isLoyaltyWalletProviderEnabled("APPLE")) {
    return respond(503);
  }

  try {
    const params = await context.params;

    const validationStatus = validateRequest(request, params);

    if (validationStatus !== null) {
      return respond(validationStatus);
    }

    const rateLimited = await limitAppleWalletWebServiceRequest(request);
    if (rateLimited) {
      return rateLimited;
    }

    const result = await prisma.$transaction(
      (tx) =>
        unregisterLoyaltyAppleWalletDevice(tx, {
          authorization: request.headers.get("authorization"),

          deviceLibraryIdentifier: params.deviceLibraryIdentifier,

          passTypeIdentifier: params.passTypeIdentifier,

          serialNumber: params.serialNumber,
        }),
      transactionOptions,
    );

    switch (result.status) {
      case "UNREGISTERED":
        return respond(200);

      case "UNAUTHORIZED":
        return respond(401);

      case "INVALID_REQUEST":
        return respond(400);
    }
  } catch {
    console.warn("TEFF Rewards: Apple Wallet unregistration failed.");

    return respond(503);
  }
}
