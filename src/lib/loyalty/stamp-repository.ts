import type { Prisma } from "@/generated/prisma/client";

import { isValidLoyaltyCalendarDate } from "./dates";

import type { LoyaltyStampRecord } from "./types";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyStampCreditInput = {
  memberId: number;
  saleId: number;
  visitDate: string;
};

export type LoyaltyStampCreditState = {
  existingSaleStamp: LoyaltyStampRecord | null;
  existingDailyStamp: LoyaltyStampRecord | null;

  alreadyCreditedSale: boolean;
  alreadyEarnedStampForDay: boolean;
};

function assertValidId(value: number, errorCode: string): void {
  if (
    !Number.isSafeInteger(value) ||
    value <= 0 ||
    value > MAX_DATABASE_INTEGER
  ) {
    throw new Error(errorCode);
  }
}

// Check whether a sale or visit has already received
// loyalty credit.
//
// The caller must hold the program and membership
// transaction locks before invoking this repository.
//
// A reversed stamp still reserves its original sale ID,
// but does not occupy the member's daily stamp allowance.
export async function loadLoyaltyStampCreditState(
  tx: Prisma.TransactionClient,
  input: LoyaltyStampCreditInput,
): Promise<LoyaltyStampCreditState> {
  const { memberId, saleId, visitDate } = input;

  assertValidId(memberId, "LOYALTY_INVALID_MEMBER_ID");

  assertValidId(saleId, "LOYALTY_INVALID_SALE_ID");

  if (!isValidLoyaltyCalendarDate(visitDate)) {
    throw new Error("LOYALTY_INVALID_VISIT_DATE");
  }

  // All stamp statuses reserve the original sale.
  const existingSaleStamp = await tx.loyaltyStamp.findUnique({
    where: {
      memberId_saleId: {
        memberId,
        saleId,
      },
    },
  });

  if (
    existingSaleStamp &&
    (existingSaleStamp.memberId !== memberId ||
      existingSaleStamp.saleId !== saleId)
  ) {
    throw new Error("LOYALTY_INCONSISTENT_SALE_STAMP");
  }

  // Match the database's partial unique index.
  // Expired and consumed stamps still count toward
  // the original calendar day's stamp allowance.
  const dailyStamps = await tx.loyaltyStamp.findMany({
    where: {
      memberId,
      visitDate,
      status: {
        in: ["AVAILABLE", "CONSUMED", "EXPIRED"],
      },
    },
    orderBy: {
      id: "asc",
    },
    take: 2,
  });

  // This should be impossible with the database
  // integrity constraints enabled.
  if (dailyStamps.length > 1) {
    throw new Error("LOYALTY_DUPLICATE_DAILY_STAMPS");
  }

  const existingDailyStamp = dailyStamps[0] ?? null;

  if (
    existingDailyStamp &&
    (existingDailyStamp.memberId !== memberId ||
      existingDailyStamp.visitDate !== visitDate ||
      !["AVAILABLE", "CONSUMED", "EXPIRED"].includes(existingDailyStamp.status))
  ) {
    throw new Error("LOYALTY_INCONSISTENT_DAILY_STAMP");
  }

  return {
    existingSaleStamp,
    existingDailyStamp,

    alreadyCreditedSale: existingSaleStamp !== null,

    alreadyEarnedStampForDay: existingDailyStamp !== null,
  };
}
