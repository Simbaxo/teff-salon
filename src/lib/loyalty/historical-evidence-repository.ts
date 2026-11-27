import type { Prisma } from "@/generated/prisma/client";

import { getLoyaltyHistoricalWindow } from "./dates";

import {
  evaluateHistoricalSaleEvidence,
  type HistoricalSaleEvidenceResult,
} from "./historical-sale-evidence";

import type { HistoricalExistingVisit } from "./historical-import";

const MAX_PREVIEW_SALES = 5000;

// Appointment dates represent calendar dates
// stored at midnight UTC, not absolute visit times.

function getAppointmentCalendarDate(value: Date): string {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    return "";
  }

  const iso = value.toISOString();

  if (!iso.endsWith("T00:00:00.000Z")) {
    return "";
  }

  return iso.slice(0, 10);
}

export async function loadHistoricalSaleEvidence(
  tx: Prisma.TransactionClient,

  input: {
    plannedLaunchAt: Date;
    lookbackDays: number;
    saleIds?: readonly number[];
  },
) {
  const window = getLoyaltyHistoricalWindow(
    input.plannedLaunchAt,
    input.lookbackDays,
  );

  // Appointment dates use UTC midnight.
  // Financial timestamps use actual Colombia-local
  // transaction boundaries.

  const appointmentStart = new Date(`${window.windowStart}T00:00:00.000Z`);

  const appointmentEnd = new Date(`${window.windowEnd}T00:00:00.000Z`);

  const appointmentRange = {
    gte: appointmentStart,
    lt: appointmentEnd,
  };

  // Enrollment revalidation must query only
  // the customer's approved historical sales.

  let requestedSaleIds: number[] | undefined;

  if (input.saleIds !== undefined) {
    if (
      input.saleIds.length > MAX_PREVIEW_SALES ||
      input.saleIds.some(
        (id) => !Number.isSafeInteger(id) || id <= 0 || id > 2_147_483_647,
      )
    ) {
      throw new Error("LOYALTY_INVALID_HISTORICAL_SALE_IDS");
    }

    requestedSaleIds = [...new Set(input.saleIds)];
  }

  const sales = await tx.sale.findMany({
    where: {
      ...(requestedSaleIds !== undefined
        ? {
            id: {
              in: requestedSaleIds,
            },
          }
        : {}),

      OR: [
        {
          saleAppointments: {
            some: {
              appointment: {
                date: appointmentRange,
              },
            },
          },
        },

        {
          lineItems: {
            some: {
              appointment: {
                is: {
                  date: appointmentRange,
                },
              },
            },
          },
        },

        // Include otherwise unattributed sales
        // for administrative review.

        {
          saleAppointments: {
            none: {},
          },

          createdAt: {
            gte: window.startInclusive,
            lt: window.endExclusive,
          },
        },
      ],
    },

    select: {
      id: true,
      subtotal: true,
      discountTotal: true,
      finalTotal: true,
      createdAt: true,

      refunds: {
        take: 1,
        select: {
          id: true,
        },
      },

      saleAppointments: {
        select: {
          appointment: {
            select: {
              id: true,
              customerId: true,
              date: true,
              startTime: true,
              status: true,

              customer: {
                select: {
                  id: true,
                  name: true,
                  phone: true,
                },
              },
            },
          },
        },
      },

      lineItems: {
        select: {
          id: true,
          itemType: true,
          unitPrice: true,
          appointmentId: true,
        },

        orderBy: {
          id: "asc",
        },
      },

      payments: {
        select: {
          id: true,
          amount: true,
        },

        orderBy: {
          id: "asc",
        },
      },

      loyaltyRedemption: {
        select: {
          id: true,
          status: true,
        },
      },

      loyaltyStamps: {
        select: {
          id: true,
          status: true,
        },
      },

      loyaltyQualifyingVisits: {
        select: {
          id: true,
          status: true,
        },
      },

      loyaltyHistoricalCredits: {
        where: {
          status: "APPLIED",
        },

        select: {
          id: true,
        },
      },

      loyaltyReviewCases: {
        select: {
          id: true,
          type: true,
          status: true,
        },
      },
    },

    orderBy: {
      id: "asc",
    },

    take: MAX_PREVIEW_SALES + 1,
  });

  // Never silently truncate an import preview.

  if (sales.length > MAX_PREVIEW_SALES) {
    throw new Error("LOYALTY_HISTORICAL_PREVIEW_LIMIT_EXCEEDED");
  }

  const results: HistoricalSaleEvidenceResult[] = [];

  for (const sale of sales) {
    const hasPendingReview = sale.loyaltyReviewCases.some(
      (review) => review.status === "PENDING",
    );

    // Existing review or reversal evidence is
    // treated conservatively.
    //
    // Absence of loyalty review evidence alone
    // does not prove absence of financial refunds.

    const hasCorrectionEvidence =
      sale.refunds.length > 0 ||
      sale.loyaltyReviewCases.some((review) => review.status !== "PENDING") ||
      sale.loyaltyStamps.some((stamp) => stamp.status === "REVERSED") ||
      sale.loyaltyQualifyingVisits.some(
        (visit) => visit.status === "REVERSED",
      ) ||
      sale.loyaltyRedemption?.status === "REVERSED";

    // Previously recorded loyalty activity
    // must not generate another historical credit.

    const alreadyCredited =
      sale.loyaltyStamps.length > 0 ||
      sale.loyaltyQualifyingVisits.length > 0 ||
      sale.loyaltyHistoricalCredits.length > 0;

    const evidence = evaluateHistoricalSaleEvidence({
      id: sale.id,

      subtotal: sale.subtotal,
      discountTotal: sale.discountTotal,
      finalTotal: sale.finalTotal,

      createdAt: sale.createdAt,

      appointments: sale.saleAppointments.map(({ appointment }) => ({
        id: appointment.id,

        customerId: appointment.customerId,

        customer: appointment.customer,

        visitDate: getAppointmentCalendarDate(appointment.date),

        startTime: appointment.startTime,

        status: appointment.status,
      })),

      lineItems: sale.lineItems,

      payments: sale.payments,

      hasLoyaltyRedemption: sale.loyaltyRedemption !== null,

      alreadyCredited,

      hasPendingReview,

      hasCorrectionEvidence,
    });

    results.push(evidence);
  }

  // Existing non-reversed stamps occupy their
  // original customer visit dates.

  const existingStamps = await tx.loyaltyStamp.findMany({
    where: {
      status: {
        not: "REVERSED",
      },

      visitDate: {
        gte: window.windowStart,
        lt: window.windowEnd,
      },
    },

    select: {
      visitDate: true,

      member: {
        select: {
          customerId: true,
        },
      },
    },

    orderBy: {
      id: "asc",
    },
  });

  const existingVisits: HistoricalExistingVisit[] = existingStamps.map(
    (stamp) => ({
      customerId: stamp.member.customerId,

      visitDate: stamp.visitDate,
    }),
  );

  const accepted = results.filter((result) => result.success === true);

  const rejected = results.filter((result) => result.success === false);

  return {
    window,

    salesEvaluated: sales.length,

    accepted,

    rejected,

    existingVisits,
  };
}

export type HistoricalEvidenceRepositoryResult = Awaited<
  ReturnType<typeof loadHistoricalSaleEvidence>
>;
