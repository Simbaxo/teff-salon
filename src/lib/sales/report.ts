import { addTeffDays, getTeffDayOfWeek, getTeffToday } from "../datetime";
export const methods: Record<string, string> = {
  CASH: "Efectivo",
  BOLD: "Bold",
  TRANSFER: "Transferencia",
};
export const money = (n: number) =>
  new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(n);
export const dayLabel = (d: string) =>
  new Date(d + "T12:00:00Z").toLocaleDateString("es-CO", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
export const monday = (day = getTeffToday()) =>
  addTeffDays(day, -((getTeffDayOfWeek(day) + 6) % 7));
export const dayOf = (date: Date) =>
  date.toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
export const normalize = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
export function validDate(day: string) {
  return /^20\d\d-\d\d-\d\d$/.test(day) && addTeffDays(day, 0) === day;
}
export function summarize(
  rows: {
    finalTotal: number;
    discountTotal: number;
    customers: { id: number }[];
    payments: {
      amount: number;
      processingFee: number;
      paymentMethod: string;
    }[];
    tips: { amount: number; paymentMethod: string }[];
  }[],
) {
  let sales = 0,
    tips = 0,
    paid = 0,
    fees = 0,
    discounts = 0,
    cashTips = 0;
  const customers = new Set<number>(),
    byMethod: Record<string, number> = { CASH: 0, BOLD: 0, TRANSFER: 0 };
  for (const row of rows) {
    sales += row.finalTotal;
    discounts += row.discountTotal;
    row.customers.forEach((c) => customers.add(c.id));
    for (const p of row.payments) {
      paid += p.amount;
      fees += p.processingFee;
      byMethod[p.paymentMethod] = (byMethod[p.paymentMethod] ?? 0) + p.amount;
    }
    for (const t of row.tips) {
      tips += t.amount;
      if (t.paymentMethod === "CASH") cashTips += t.amount;
    }
  }
  return {
    sales,
    count: rows.length,
    customers: customers.size,
    average: Math.round(sales / (rows.length || 1)),
    discounts,
    tips,
    cashTips,
    paid,
    fees,
    byMethod,
    difference: paid - sales - tips + cashTips,
  };
}
