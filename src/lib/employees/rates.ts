import type { Prisma } from "@/generated/prisma/client";

type Row = {
  employeeId: number;
  commissionBase: number;
  commissionRate: number;
  commissionAmount: number;
};
export function applyRate<T extends Row>(row: T, rate: number) {
  if (!Number.isInteger(rate) || rate < 1 || rate > 100)
    throw Error("INVALID_COMMISSION_RATE");
  return {
    ...row,
    commissionRate: rate,
    commissionAmount: Math.round(row.commissionBase * (rate / 100)),
  };
}
// Only change rates after discounts and Rewards protection have been allocated.
export async function pricedCommissions<T extends Row>(
  tx: Prisma.TransactionClient,
  rows: T[],
  week: Date,
) {
  const plans = await tx.commissionPlan.findMany({
    where: {
      employeeId: { in: rows.map((r) => r.employeeId) },
      effectiveWeek: { lte: week },
    },
    orderBy: { effectiveWeek: "desc" },
    distinct: ["employeeId"],
  });
  return rows.map((r) =>
    applyRate(r, plans.find((p) => p.employeeId === r.employeeId)?.rate ?? 50),
  );
}
