import { cookies } from "next/headers";

import { prisma } from "@/lib/prisma";

import { Prisma } from "@/generated/prisma/client";

import { isLoyaltyAuthEnabled } from "@/lib/loyalty/auth-enabled";

import { LOYALTY_SESSION_COOKIE_NAME } from "@/lib/loyalty/constants";

import { loadLoyaltyCustomerSession } from "@/lib/loyalty/session-service";

import {
  loadLoyaltyCustomerNotifications,
  countUnreadLoyaltyNotifications,
  markLoyaltyNotificationRead,
  markAllLoyaltyNotificationsRead,
} from "@/lib/loyalty/customer-notifications";

export const dynamic = "force-dynamic";

const headers = {
  "Cache-Control": "private, no-store",
};

const transactionOptions = {
  isolationLevel: Prisma.TransactionIsolationLevel.Serializable,

  maxWait: 5000,
  timeout: 10000,
};

function reject(status: number, reason: string, message: string) {
  return Response.json(
    {
      success: false,
      reason,
      message,
    },
    {
      status,
      headers,
    },
  );
}

function authenticationRequired() {
  return reject(
    401,
    "AUTHENTICATION_REQUIRED",
    "Ingresa nuevamente a TEFF Rewards.",
  );
}

function unavailable() {
  return reject(
    503,
    "LOYALTY_AUTH_DISABLED",
    "TEFF Rewards no está disponible actualmente.",
  );
}

function isValidId(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= 2_147_483_647
  );
}

function hasTrustedOrigin(request: Request): boolean {
  const configuredOrigin = process.env.TEFF_LOYALTY_PUBLIC_ORIGIN;

  const origin = request.headers.get("origin");

  if (!configuredOrigin || !origin) {
    return false;
  }

  try {
    const trusted = new URL(configuredOrigin);

    if (
      process.env.NODE_ENV === "production" &&
      trusted.protocol !== "https:"
    ) {
      return false;
    }

    return origin === trusted.origin;
  } catch {
    return false;
  }
}

async function getSessionToken() {
  const cookieStore = await cookies();

  return cookieStore.get(LOYALTY_SESSION_COOKIE_NAME)?.value;
}

export async function GET(request: Request) {
  if (!isLoyaltyAuthEnabled()) {
    return unavailable();
  }

  const token = await getSessionToken();

  if (!token) {
    return authenticationRequired();
  }

  const url = new URL(request.url);

  const cursorValues = url.searchParams.getAll("beforeId");

  let beforeId: number | null = null;

  if (cursorValues.length > 1) {
    return reject(400, "INVALID_CURSOR", "La página solicitada no es válida.");
  }

  if (cursorValues.length === 1) {
    const raw = cursorValues[0];

    if (!/^[1-9]\d{0,9}$/.test(raw)) {
      return reject(
        400,
        "INVALID_CURSOR",
        "La página solicitada no es válida.",
      );
    }

    beforeId = Number(raw);

    if (!isValidId(beforeId)) {
      return reject(
        400,
        "INVALID_CURSOR",
        "La página solicitada no es válida.",
      );
    }
  }

  try {
    const now = new Date();

    const result = await prisma.$transaction(async (tx) => {
      const session = await loadLoyaltyCustomerSession(tx, token, now);

      if (!session) {
        return null;
      }

      const memberId = session.member.id;

      const page = await loadLoyaltyCustomerNotifications(tx, {
        memberId,
        beforeId,
        now,
      });

      const unreadCount = await countUnreadLoyaltyNotifications(
        tx,
        memberId,
        now,
      );

      return {
        ...page,
        unreadCount,
      };
    }, transactionOptions);

    if (!result) {
      return authenticationRequired();
    }

    return Response.json(
      {
        success: true,
        ...result,
      },
      { headers },
    );
  } catch (error) {
    console.error(
      "Rewards notifications lookup failed:",
      error instanceof Error ? error.name : "Unknown error",
    );

    return reject(
      500,
      "NOTIFICATIONS_UNAVAILABLE",
      "No se pudieron cargar tus notificaciones.",
    );
  }
}

export async function POST(request: Request) {
  if (!isLoyaltyAuthEnabled()) {
    return unavailable();
  }

  if (!hasTrustedOrigin(request)) {
    return reject(403, "INVALID_ORIGIN", "La solicitud no está autorizada.");
  }

  const token = await getSessionToken();

  if (!token) {
    return authenticationRequired();
  }

  const contentType = request.headers.get("content-type") ?? "";

  if (contentType.split(";")[0].trim().toLowerCase() !== "application/json") {
    return reject(
      415,
      "INVALID_CONTENT_TYPE",
      "El formato de la solicitud no es válido.",
    );
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return reject(400, "INVALID_REQUEST", "La solicitud no es válida.");
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return reject(400, "INVALID_REQUEST", "La solicitud no es válida.");
  }

  const payload = body as Record<string, unknown>;

  const action = payload.action;

  const notificationId = payload.notificationId;

  const allowedFields =
    action === "MARK_READ" ? ["action", "notificationId"] : ["action"];

  if (
    Object.keys(payload).some((key) => !allowedFields.includes(key)) ||
    (action !== "MARK_READ" && action !== "MARK_ALL_READ") ||
    (action === "MARK_READ" && !isValidId(notificationId))
  ) {
    return reject(400, "INVALID_REQUEST", "La solicitud no es válida.");
  }

  try {
    const now = new Date();

    const result = await prisma.$transaction(async (tx) => {
      const session = await loadLoyaltyCustomerSession(tx, token, now);

      if (!session) {
        return null;
      }

      const memberId = session.member.id;

      const updated =
        action === "MARK_READ" && isValidId(notificationId)
          ? await markLoyaltyNotificationRead(tx, {
              memberId,
              notificationId,
              now,
            })
          : await markAllLoyaltyNotificationsRead(tx, {
              memberId,
              now,
            });

      const unreadCount = await countUnreadLoyaltyNotifications(
        tx,
        memberId,
        now,
      );

      return {
        updatedCount: updated.updatedCount,
        unreadCount,
        readAt: now,
      };
    }, transactionOptions);

    if (!result) {
      return authenticationRequired();
    }

    return Response.json(
      {
        success: true,
        ...result,
      },
      { headers },
    );
  } catch (error) {
    console.error(
      "Rewards notification update failed:",
      error instanceof Error ? error.name : "Unknown error",
    );

    return reject(
      500,
      "NOTIFICATION_UPDATE_FAILED",
      "No se pudieron actualizar tus notificaciones.",
    );
  }
}
