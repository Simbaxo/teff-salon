import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { canManageStaff } from "@/lib/auth-roles";

import { isLoyaltyAuthEnabled } from "@/lib/loyalty/auth-enabled";

import { loadLoyaltyProgram } from "@/lib/loyalty/program-repository";

import { loadLoyaltyMemberByCustomerId } from "@/lib/loyalty/member-repository";

import { loadLoyaltyMemberBalance } from "@/lib/loyalty/member-balance";
import { loadLoyaltyMemberActivity } from "@/lib/loyalty/member-activity";

export const dynamic = "force-dynamic";

const headers = {
  "Cache-Control": "no-store",
};

export async function GET(request: Request) {
  const session = await auth();

  if (!session?.user) {
    return Response.json({ error: "Unauthorized" }, { status: 401, headers });
  }

  if (!canManageStaff(session.user.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403, headers });
  }

  if (!isLoyaltyAuthEnabled()) {
    return Response.json(
      {
        error: "TEFF Rewards no está disponible actualmente.",
      },
      { status: 503, headers },
    );
  }

  const { searchParams } = new URL(request.url);

  const query = (searchParams.get("q") ?? "").trim().slice(0, 100);

  const customerIdValue = searchParams.get("customerId");

  try {
    // Detailed membership information.

    if (customerIdValue !== null) {
      const customerId = Number(customerIdValue);

      if (
        !Number.isSafeInteger(customerId) ||
        customerId <= 0 ||
        customerId > 2_147_483_647
      ) {
        return Response.json(
          { error: "Cliente no válido." },
          { status: 400, headers },
        );
      }

      const result = await prisma.$transaction(
        async (tx) => {
          const now = new Date();

          const configuration = await loadLoyaltyProgram(tx);

          if (!configuration.success) {
            return {
              available: false,
              reason: configuration.reason,
              message: configuration.message,
            };
          }

          const program = configuration.data;

          if (program.status === "DRAFT") {
            return {
              available: false,
              reason: "PROGRAM_INACTIVE",
              message: "El programa aún no está activo.",
            };
          }

          const customer = await tx.customer.findUnique({
            where: { id: customerId },
            select: {
              id: true,
              name: true,
              phone: true,
            },
          });

          if (!customer) {
            return {
              available: false,
              reason: "CUSTOMER_NOT_FOUND",
              message: "No se encontró el cliente.",
            };
          }

          const membership = await loadLoyaltyMemberByCustomerId(
            tx,
            customer.id,
            now,
          );

          if (!membership.success) {
            return {
              available: false,
              customer,
              reason: membership.reason,
              message: membership.message,
            };
          }

          const balance = await loadLoyaltyMemberBalance(tx, {
            program,
            member: membership.data.member,
            now,
          });

          return {
            available: true,
            customer,

            membershipStatus: balance.membershipStatus,

            programStatus: balance.programStatus,

            progress: balance.progress,

            requiresOwnerReview: balance.requiresOwnerReview,

            activity: await loadLoyaltyMemberActivity(
              tx,
              membership.data.member.id,
              now,
            ),

            rewards: balance.rewards.map((reward) => ({
              id: reward.id,
              type: reward.type,
              discountPercent: reward.discountPercent,
              maximumDiscount: reward.maximumDiscount,
              minimumPurchase: reward.minimumPurchase,
              expiresAt: reward.expiresAt,
              status: reward.status,
            })),
          };
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,

          maxWait: 5000,
          timeout: 10000,
        },
      );

      return Response.json(result, { headers });
    }

    // Search existing customers.

    const phoneDigits = /^[+\d\s().-]+$/.test(query)
      ? query.replace(/\D/g, "")
      : "";

    const canSearch = phoneDigits ? phoneDigits.length >= 3 : query.length >= 2;

    if (!canSearch) {
      return Response.json({ customers: [] }, { headers });
    }

    const customers = await prisma.customer.findMany({
      where: phoneDigits
        ? {
            phone: {
              contains: phoneDigits,
            },
          }
        : {
            name: {
              contains: query,
              mode: "insensitive",
            },
          },

      select: {
        id: true,
        name: true,
        phone: true,

        loyaltyMember: {
          select: {
            status: true,
            enrolledAt: true,
          },
        },
      },

      orderBy: [{ name: "asc" }, { id: "asc" }],

      take: 20,
    });

    return Response.json({ customers }, { headers });
  } catch (error) {
    console.error(
      "Staff Rewards lookup failed:",
      error instanceof Error ? error.name : "Unknown error",
    );

    return Response.json(
      {
        error: "No se pudo consultar TEFF Rewards.",
      },
      { status: 500, headers },
    );
  }
}
