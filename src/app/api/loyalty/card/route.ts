import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { isLoyaltyAuthEnabled } from "@/lib/loyalty/auth-enabled";
import { LOYALTY_SESSION_COOKIE_NAME } from "@/lib/loyalty/constants";
import { loadLoyaltyCustomerCard } from "@/lib/loyalty/customer-card";
import {
  isLoyaltyWalletProviderEnabled,
  isLoyaltyWalletSyncEnabled,
} from "@/lib/loyalty/wallet-config";

export const dynamic = "force-dynamic";

const headers = {
  "Cache-Control": "private, no-store",
};

export async function GET() {
  if (!isLoyaltyAuthEnabled()) {
    return Response.json(
      {
        success: false,
        reason: "LOYALTY_AUTH_DISABLED",
        message: "TEFF Rewards no está disponible actualmente.",
      },
      {
        status: 503,
        headers,
      },
    );
  }

  const cookieStore = await cookies();

  const token = cookieStore.get(LOYALTY_SESSION_COOKIE_NAME)?.value;

  if (!token) {
    return Response.json(
      {
        success: false,
        reason: "AUTHENTICATION_REQUIRED",
        message: "Ingresa a tu membresía TEFF Rewards.",
      },
      {
        status: 401,
        headers,
      },
    );
  }

  try {
    const card = await prisma.$transaction(
      (tx) => loadLoyaltyCustomerCard(tx, token, new Date()),
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,

        maxWait: 5000,
        timeout: 10000,
      },
    );

    if (!card) {
      return Response.json(
        {
          success: false,
          reason: "SESSION_UNAVAILABLE",
          message: "Tu sesión no está disponible. Ingresa nuevamente.",
        },
        {
          status: 401,
          headers,
        },
      );
    }

    return Response.json(
      {
        success: true,
        card: {
          ...card,
          appleWalletAvailable: isLoyaltyWalletProviderEnabled("APPLE"),
          googleWalletAvailable:
            isLoyaltyWalletProviderEnabled("GOOGLE") &&
            isLoyaltyWalletSyncEnabled(),
        },
      },
      { headers },
    );
  } catch (error) {
    console.error(
      "Rewards card lookup failed:",
      error instanceof Error ? error.name : "Unknown error",
    );

    return Response.json(
      {
        success: false,
        reason: "CARD_UNAVAILABLE",
        message: "No se pudo cargar tu tarjeta. Intenta nuevamente.",
      },
      {
        status: 500,
        headers,
      },
    );
  }
}
