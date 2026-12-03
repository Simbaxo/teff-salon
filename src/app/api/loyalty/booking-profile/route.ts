import { cookies } from "next/headers";

import { Prisma } from "@/generated/prisma/client";
import { isLoyaltyAuthEnabled } from "@/lib/loyalty/auth-enabled";
import { LOYALTY_SESSION_COOKIE_NAME } from "@/lib/loyalty/constants";
import { getAppointmentWhatsappPreference } from "@/lib/loyalty/appointment-whatsapp-preference";
import { loadLoyaltyCustomerSession } from "@/lib/loyalty/session-service";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store" };

export async function GET() {
  if (!isLoyaltyAuthEnabled()) {
    return Response.json({ available: false, member: null }, { headers });
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(LOYALTY_SESSION_COOKIE_NAME)?.value;

  if (!token) {
    return Response.json({ available: true, member: null }, { headers });
  }

  try {
    const member = await prisma.$transaction(
      async (tx) => {
        const session = await loadLoyaltyCustomerSession(tx, token);
        const phone = session?.member.verifiedPhone;

        if (!session || !phone) {
          return null;
        }

        const customer = await tx.customer.findUnique({
          where: { id: session.customerId },
          select: { name: true, email: true },
        });

        return customer
          ? {
              name: customer.name,
              phone,
              email: customer.email,
              appointmentWhatsappConsent: getAppointmentWhatsappPreference(
                session.member,
              ),
            }
          : null;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    return Response.json({ available: true, member }, { headers });
  } catch {
    return Response.json({ member: null }, { status: 503, headers });
  }
}
