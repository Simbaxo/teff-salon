import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { canCheckout } from "@/lib/auth-roles";

import { isLoyaltyCheckoutEnabled } from "@/lib/checkout/is-loyalty-checkout-enabled";

import { resolveLoyaltyCheckoutCustomer } from "@/lib/checkout/prepare-loyalty-checkout";

import { loadLoyaltyProgram } from "@/lib/loyalty/program-repository";

import { loadLoyaltyMemberByCustomerId } from "@/lib/loyalty/member-repository";

import { loadLoyaltyMemberBalance } from "@/lib/loyalty/member-balance";

import { loadLoyaltyRedemptionEligibility } from "@/lib/loyalty/redemption-eligibility";

import { getLoyaltyLocalDate } from "@/lib/loyalty/dates";

const MAX_DATABASE_INTEGER = 2_147_483_647;

function isValidId(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= MAX_DATABASE_INTEGER
  );
}

function isValidMoney(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= MAX_DATABASE_INTEGER
  );
}

function unavailable(reason: string, message: string) {
  return {
    available: false as const,
    reason,
    message,
  };
}

// Read-only loyalty preview for an existing checkout.
//
// Submitted amounts are estimates from the current editor.
// They never authorize a discount or consume a reward.
//
// The final checkout transaction independently validates
// customer identity, financial totals and reward eligibility.

export async function POST(request: Request) {
  const session = await auth();

  if (!session?.user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!canCheckout(session.user.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  if (!isLoyaltyCheckoutEnabled()) {
    return Response.json(
      unavailable(
        "LOYALTY_CHECKOUT_DISABLED",
        "TEFF Rewards no está disponible actualmente.",
      ),
    );
  }

  try {
    const body = await request.json();

    const { appointmentId, subtotal, regularDiscountTotal } = body ?? {};

    if (
      !isValidId(appointmentId) ||
      !isValidMoney(subtotal) ||
      !isValidMoney(regularDiscountTotal) ||
      regularDiscountTotal > subtotal
    ) {
      return Response.json(
        {
          error: "La información del cobro no es válida.",
        },
        { status: 400 },
      );
    }

    const result = await prisma.$transaction(
      async (tx) => {
        const now = new Date();

        // Resolve customer identity from the appointment,
        // never from a client-supplied membership ID.

        const appointment = await tx.appointment.findUnique({
          where: {
            id: appointmentId,
          },
          select: {
            id: true,
            customerId: true,
            bookingId: true,
            date: true,
            status: true,
          },
        });

        if (!appointment) {
          return unavailable(
            "APPOINTMENT_NOT_FOUND",
            "No se encontró la cita.",
          );
        }

        // Load the full customer visit.

        const visitAppointments =
          appointment.bookingId === null
            ? [appointment]
            : await tx.appointment.findMany({
                where: {
                  bookingId: appointment.bookingId,
                },
                select: {
                  id: true,
                  customerId: true,
                  bookingId: true,
                  date: true,
                  status: true,
                },
              });

        if (
          visitAppointments.length === 0 ||
          visitAppointments.some(
            (item) =>
              item.status !== "CHECKED_IN" && item.status !== "IN_PROGRESS",
          )
        ) {
          return unavailable(
            "CHECKOUT_NOT_READY",
            "La cita todavía no está disponible para el cobro.",
          );
        }

        const customerId = resolveLoyaltyCheckoutCustomer(visitAppointments);

        if (customerId === null) {
          return unavailable(
            "CUSTOMER_ATTRIBUTION_AMBIGUOUS",
            "No se pudo identificar un único cliente.",
          );
        }

        const today = getLoyaltyLocalDate(now);

        const sameDayCheckout = visitAppointments.every(
          (item) => item.date.toISOString().slice(0, 10) === today,
        );

        if (!sameDayCheckout) {
          return unavailable(
            "HISTORICAL_CHECKOUT",
            "Las ventas de otras fechas requieren revisión.",
          );
        }

        // Acquire the program lock before membership locks.

        const programResult = await loadLoyaltyProgram(tx, "SHARED");

        if (!programResult.success) {
          return unavailable(programResult.reason, programResult.message);
        }

        const program = programResult.data;

        if (program.status === "DRAFT") {
          return unavailable(
            "PROGRAM_INACTIVE",
            "TEFF Rewards aún no está activo.",
          );
        }

        const memberResult = await loadLoyaltyMemberByCustomerId(
          tx,
          customerId,
          now,
        );

        if (!memberResult.success) {
          return unavailable(memberResult.reason, memberResult.message);
        }

        const member = memberResult.data.member;

        // Load current membership progress.

        const balance = await loadLoyaltyMemberBalance(tx, {
          program,
          member,
          now,
        });

        if (!balance.canViewCard) {
          return unavailable(
            "MEMBER_NOT_ELIGIBLE",
            "La membresía no está disponible.",
          );
        }

        // Find the oldest reward eligible for this purchase.

        const eligibility = await loadLoyaltyRedemptionEligibility(tx, {
          program,
          member,
          customerId,
          eligibleSubtotal: subtotal,
          regularDiscountTotal,
          now,
        });

        const reward = eligibility.success ? eligibility.data.preview : null;

        const netPurchase = subtotal - regularDiscountTotal;

        return {
          available: true as const,

          programStatus: balance.programStatus,

          progress: {
            availableStamps: balance.progress.availableStamps,

            requiredStamps: balance.progress.requiredStamps,

            remainingStamps: balance.progress.remainingStamps,

            availableRewards: balance.progress.availableRewards,
          },

          canEarnStamps: balance.canEarnStamps,

          minimumQualifyingPurchase: balance.minimumQualifyingPurchase,

          purchaseMeetsMinimum:
            netPurchase >= balance.minimumQualifyingPurchase,

          nextRewardDiscountPercent: balance.nextRewardDiscountPercent,

          requiresOwnerReview: balance.requiresOwnerReview,

          reward: reward
            ? {
                rewardId: reward.rewardId,
                rewardType: reward.rewardType,
                discountPercent: reward.discountPercent,
                maximumDiscount: reward.maximumDiscount,
                minimumPurchase: reward.minimumPurchase,
                discountAmount: reward.discountAmount,
                protectedCommissionBaseAmount:
                  reward.protectedCommissionBaseAmount,
              }
            : null,

          rewardUnavailableReason: eligibility.success
            ? null
            : eligibility.reason,

          rewardUnavailableMessage: eligibility.success
            ? null
            : eligibility.message,

          subtotal,

          regularDiscountTotal,
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,

        maxWait: 5000,
        timeout: 10000,
      },
    );

    return Response.json(result, {
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Failed to load loyalty checkout preview:", error);

    return Response.json(
      {
        error: "No se pudo consultar TEFF Rewards.",
      },
      { status: 500 },
    );
  }
}
