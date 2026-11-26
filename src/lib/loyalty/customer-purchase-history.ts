import type { Prisma } from "@/generated/prisma/client";

import { resolveSaleItemCustomer } from "../technicians/resolve-sale-item-customer";

import {
  loadLoyaltyHistoricalReviewRestrictions,
  isLoyaltyHistoricalSaleRestricted,
} from "./historical-review-restrictions";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyCustomerPurchaseHistoryInput = {
  customerId: number;
  excludeSaleId?: number;
};

export type LoyaltyCustomerPurchaseHistory = {
  customerId: number;

  status: "NEW_CUSTOMER" | "EXISTING_CUSTOMER" | "REQUIRES_REVIEW";

  hasPreviousCompletedPurchase: boolean;

  eligibleForWelcomeReward: boolean;

  previousSaleId: number | null;

  ambiguousSaleId: number | null;
};

function isValidId(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER
  );
}

// Determine customer purchase history using
// persisted sales, including purchases made
// before the loyalty program was launched.
//
// The caller must hold the appropriate
// customer identity and membership locks.
//
// excludeSaleId prevents the current checkout
// from being counted as a previous purchase.
export async function loadLoyaltyCustomerPurchaseHistory(
  tx: Prisma.TransactionClient,
  input: LoyaltyCustomerPurchaseHistoryInput,
): Promise<LoyaltyCustomerPurchaseHistory> {
  const { customerId, excludeSaleId } = input;

  if (!isValidId(customerId)) {
    throw new Error("LOYALTY_INVALID_CUSTOMER_ID");
  }

  if (excludeSaleId !== undefined && !isValidId(excludeSaleId)) {
    throw new Error("LOYALTY_INVALID_SALE_ID");
  }

  const customer = await tx.customer.findUnique({
    where: {
      id: customerId,
    },
    select: {
      id: true,
      phone: true,
    },
  });

  if (!customer) {
    throw new Error("LOYALTY_CUSTOMER_NOT_FOUND");
  }

  // Shared anonymous customer profiles cannot
  // establish reliable individual purchase history.
  if (
    typeof customer.phone !== "string" ||
    !/^\+[1-9]\d{7,14}$/.test(customer.phone)
  ) {
    return {
      customerId,
      status: "REQUIRES_REVIEW",
      hasPreviousCompletedPurchase: false,
      eligibleForWelcomeReward: false,
      previousSaleId: null,
      ambiguousSaleId: null,
    };
  }

  // Search completed sales associated with the
  // customer through either sale appointments
  // or directly attributed line items.
  const sales = await tx.sale.findMany({
    where: {
      ...(excludeSaleId !== undefined
        ? {
            id: {
              not: excludeSaleId,
            },
          }
        : {}),

      OR: [
        {
          saleAppointments: {
            some: {
              appointment: {
                customerId,
              },
            },
          },
        },
        {
          lineItems: {
            some: {
              appointment: {
                customerId,
              },
            },
          },
        },
      ],
    },

    select: {
      id: true,

      saleAppointments: {
        select: {
          appointment: {
            select: {
              customerId: true,
              customer: {
                select: {
                  name: true,
                },
              },
            },
          },
        },
      },

      lineItems: {
        where: {
          itemType: {
            in: ["SERVICE", "ADDON"],
          },
          unitPrice: {
            gt: 0,
          },
        },

        select: {
          appointment: {
            select: {
              customerId: true,
              customer: {
                select: {
                  name: true,
                },
              },
            },
          },
        },
      },
    },

    orderBy: {
      id: "asc",
    },
  });

  // Check administrative restrictions on all
  // historical sales associated with this customer.
  //
  // Include reviews without an identified membership.

  const historicalRestrictions =
    await loadLoyaltyHistoricalReviewRestrictions(tx, {
      saleIds: sales.map((sale) => sale.id),
    });

  let ambiguousSaleId: number | null = null;

  for (const sale of sales) {
    // A disputed historical sale cannot establish
    // reliable customer purchase attribution.
    //
    // Continue evaluating other sales because a
    // confirmed previous purchase still establishes
    // that the customer is not new.

    if (
      isLoyaltyHistoricalSaleRestricted(
        historicalRestrictions,
        sale.id,
      )
    ) {
      ambiguousSaleId ??= sale.id;

      continue;
    }

    // Legacy sales without eligible line items
    // cannot be confidently classified.
    if (sale.lineItems.length === 0) {
      ambiguousSaleId ??= sale.id;

      continue;
    }

    for (const item of sale.lineItems) {
      const resolved = resolveSaleItemCustomer({
        appointment: item.appointment,

        sale: {
          saleAppointments: sale.saleAppointments,
        },
      });

      if (
        resolved.status === "RESOLVED" &&
        resolved.customerId === customerId
      ) {
        return {
          customerId,
          status: "EXISTING_CUSTOMER",
          hasPreviousCompletedPurchase: true,
          eligibleForWelcomeReward: false,
          previousSaleId: sale.id,
          ambiguousSaleId: null,
        };
      }

      if (resolved.status === "AMBIGUOUS" || resolved.status === "UNKNOWN") {
        ambiguousSaleId ??= sale.id;
      }
    }
  }

  // Do not automatically issue a welcome reward
  // when historical purchase ownership is unclear.
  if (ambiguousSaleId !== null) {
    return {
      customerId,
      status: "REQUIRES_REVIEW",
      hasPreviousCompletedPurchase: false,
      eligibleForWelcomeReward: false,
      previousSaleId: null,
      ambiguousSaleId,
    };
  }

  return {
    customerId,
    status: "NEW_CUSTOMER",
    hasPreviousCompletedPurchase: false,
    eligibleForWelcomeReward: true,
    previousSaleId: null,
    ambiguousSaleId: null,
  };
}
