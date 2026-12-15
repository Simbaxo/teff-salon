import { addTeffDays } from "../datetime";
import { dayOf, monday, summarize, validDate } from "../sales/report";
import { calculateProfitLoss } from "../expenses/calculate-profit-loss";

export const periods = {
  today: "Hoy",
  week: "Semana",
  month: "Mes",
  year: "Año",
  custom: "Rango",
};
export type Period = keyof typeof periods;
export type Range = { from: string; to: string };
export const span = ({ from, to }: Range) =>
  1 + (Date.parse(to) - Date.parse(from)) / 86400000;
export function selection(
  today: string,
  q: Record<string, string | undefined>,
) {
  const period: Period =
    typeof q.period === "string" && Object.hasOwn(periods, q.period)
      ? (q.period as Period)
      : "month";
  const { from = "", to = "" } = q;
  const invalid =
    period === "custom" &&
    !(
      typeof from === "string" &&
      typeof to === "string" &&
      validDate(from) &&
      validDate(to) &&
      from <= to &&
      to <= today &&
      span({ from, to }) <= 366
    );
  const current =
    period === "custom" && !invalid
      ? { from, to }
      : {
          from:
            period === "today"
              ? today
              : period === "week"
                ? monday(today)
                : period === "year"
                  ? today.slice(0, 4) + "-01-01"
                  : today.slice(0, 7) + "-01",
          to: today,
        };
  const previous = {
    from: addTeffDays(current.from, -span(current)),
    to: addTeffDays(current.from, -1),
  };
  return { period, current, previous, invalid };
}
type Sale = Omit<Parameters<typeof summarize>[0][number], "customers"> & {
  createdAt: Date;
  commissions: { commissionAmount: number }[];
  saleAppointments: { appointment: { customerId: number } }[];
};
export type Records = {
  sales: Sale[];
  expenses: { expenseDate: Date; amount: number }[];
  weeks: {
    startDate: Date;
    status: string;
    entries: { salaryTotal: number; bonusesTotal: number; status: string }[];
  }[];
};
const iso = (date: Date) => date.toISOString().slice(0, 10);
export function summary(range: Range, data: Records) {
  const inside = (d: string) => d >= range.from && d <= range.to;
  const points = new Map<
    string,
    { label: string; sales: number; profit: number; count: number }
  >();
  const monthly = span(range) > 45;
  function point(d: string) {
    const label = monthly ? d.slice(0, 7) : d;
    if (!points.has(label))
      points.set(label, { label, sales: 0, profit: 0, count: 0 });
    return points.get(label)!;
  }
  for (let d = range.from; d <= range.to; d = addTeffDays(d, 1)) point(d);
  let technicianCommissions = 0,
    approvedExpenses = 0,
    fixedSalaries = 0,
    payrollBonuses = 0,
    missing = 0,
    drafts = 0,
    unbalanced = 0;
  const rows = data.sales.flatMap((s) => {
    const d = dayOf(s.createdAt);
    if (!inside(d)) return [];
    const c = s.commissions.reduce((n, v) => n + v.commissionAmount, 0);
    technicianCommissions += c;
    const p = point(d);
    p.sales += s.finalTotal;
    p.count++;
    p.profit += s.finalTotal - c;
    const row = {
      ...s,
      customers: s.saleAppointments.map((a) => ({
        id: a.appointment.customerId,
      })),
    };
    if (summarize([row]).difference !== 0) unbalanced++;
    return [row];
  });
  for (const e of data.expenses) {
    const d = iso(e.expenseDate);
    if (!inside(d)) continue;
    approvedExpenses += e.amount;
    point(d).profit -= e.amount;
  }
  const weeks = new Map(data.weeks.map((w) => [iso(w.startDate), w]));
  for (
    let start = monday(range.from);
    start <= range.to;
    start = addTeffDays(start, 7)
  ) {
    const w = weeks.get(start);
    if (!w?.entries.length) {
      missing++;
      continue;
    }
    if (w.status === "DRAFT" || w.entries.some((e) => e.status === "DRAFT"))
      drafts++;
    for (let i = 0; i < 7; i++) {
      const d = addTeffDays(start, i);
      if (!inside(d)) continue;
      // Same rounding as allocateWeeklySalaryToMonth, with remainder on Sunday.
      const share = (v: number) => Math.floor(v / 7) + (i === 6 ? v % 7 : 0);
      for (const e of w.entries) {
        const salary = share(e.salaryTotal),
          bonus = share(e.bonusesTotal);
        fixedSalaries += salary;
        payrollBonuses += bonus;
        point(d).profit -= salary + bonus;
      }
    }
  }
  const totals = summarize(rows);
  const result = calculateProfitLoss({
    salesRevenue: totals.sales,
    approvedExpenses,
    technicianCommissions,
    fixedSalaries,
    payrollBonuses,
  });
  return {
    ...totals,
    ...result,
    technicianCommissions,
    fixedSalaries,
    payrollBonuses,
    missing,
    drafts,
    unbalanced,
    points: [...points.values()],
  };
}
export type Summary = ReturnType<typeof summary>;
