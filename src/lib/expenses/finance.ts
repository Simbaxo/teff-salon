import { dayOf, summarize } from "../sales/report";

export function validMonth(month: unknown): month is string {
  return typeof month === "string" && /^20\d\d-(0[1-9]|1[0-2])$/.test(month);
}
export function validLimits(
  value: unknown,
  ids: Set<number>,
): value is Record<string, number> {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.entries(value).every(
      ([id, amount]) =>
        /^[1-9]\d*$/.test(id) &&
        ids.has(Number(id)) &&
        Number.isSafeInteger(amount) &&
        amount >= 0 &&
        amount <= 99999999999,
    )
  );
}

type Sale = Omit<Parameters<typeof summarize>[0][number], "customers"> & {
  id: number;
  createdAt: Date;
  saleAppointments: { appointment: { customerId: number | null } }[];
};
export function income(sales: Sale[]) {
  const rows = sales.map((s) => ({
    ...s,
    customers: s.saleAppointments.flatMap(({ appointment: a }) =>
      a.customerId ? [{ id: a.customerId }] : [],
    ),
  }));
  const days: Record<string, number> = {};
  const exceptions: { id: number; difference: number }[] = [];
  for (const row of rows) {
    const day = dayOf(row.createdAt);
    days[day] = (days[day] ?? 0) + row.finalTotal;
    const { difference } = summarize([row]);
    if (difference) exceptions.push({ id: row.id, difference });
  }
  return { ...summarize(rows), days, exceptions };
}

export function breakEven(
  fixed: number,
  commission: number,
  other: number,
  days: number,
) {
  if (
    ![fixed, commission, other, days].every(
      (n) => Number.isFinite(n) && n >= 0,
    ) ||
    !Number.isSafeInteger(fixed) ||
    !Number.isInteger(days) ||
    days < 1 ||
    days > 31 ||
    commission + other >= 100
  )
    return null;
  const monthly = Math.ceil(
    (fixed * 10000) / Math.round((100 - commission - other) * 100),
  );
  if (!Number.isSafeInteger(monthly)) return null;
  return { monthly, daily: Math.ceil(monthly / days) };
}

export function cashFlow(
  paid: number,
  expenses: number,
  payroll: number,
  refunds: number,
) {
  return {
    expenses,
    payroll,
    refunds,
    net: paid - expenses - payroll - refunds,
  };
}

export type FinanceData = {
  month: string;
  income: ReturnType<typeof income>;
  flow: ReturnType<typeof cashFlow>;
  recurring: number;
  pending: number;
  unpaid: number;
  categories: { id: number; name: string; active: boolean; spent: number }[];
  budget: { limits: Record<string, number>; revision: number };
  confirmed: import("./calculate-profit-loss").ProfitLossResult;
  projected: import("./calculate-profit-loss").ProfitLossResult;
  breakdown: {
    technicianCommissions: number;
    confirmedSalaries: number;
    provisionalSalaries: number;
    confirmedBonuses: number;
    provisionalBonuses: number;
    approvedExpenses: number;
  };
  warnings: string[];
  payrollCompleteness: {
    missingWeeks: string[];
    unreviewedWeeks: string[];
    complete: boolean;
  };
  salesCount: number;
};
