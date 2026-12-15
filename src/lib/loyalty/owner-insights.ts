import { getLoyaltyLocalDate } from "./dates";
import { getTeffDayStart, addTeffDays } from "../datetime";
import { calculateLoyaltyDiscount } from "./discounts";
import type { LoyaltyDiscountTerms } from "./types";
export const day = 86400000;
export function monthWindows(now: Date) {
  const current = getTeffDayStart(getLoyaltyLocalDate(now).slice(0, 8) + "01");
  const previous = getTeffDayStart(
    addTeffDays(getLoyaltyLocalDate(current), -1).slice(0, 8) + "01",
  );
  return [
    { gte: current, lte: now },
    {
      gte: previous,
      lte: new Date(Math.min(+current - 1, +previous + (+now - +current))),
    },
  ];
}
export function scenario(
  price: number,
  qty: number,
  rate: number,
  terms: LoyaltyDiscountTerms,
) {
  if (
    !Number.isInteger(qty) ||
    qty < 1 ||
    qty > 100000 ||
    !Number.isFinite(rate) ||
    rate < 0 ||
    rate > 100
  )
    return null;
  const result = calculateLoyaltyDiscount(price, terms);
  if (!result.success) return null;
  const discount = result.data.discountAmount;
  const commission = terms.protectTechnicianCommissions
    ? 0
    : Math.round((price * rate) / 100) -
      Math.round(((price - discount) * rate) / 100);
  return {
    discount: discount * qty,
    commission: commission * qty,
    cost: (discount - commission) * qty,
  };
}
export const filters = {
  all: "Todos",
  active: "Activos",
  near: "A un sello",
  risk: "Sin visita hace 30 días o más",
  new: "Sin visitas válidas",
  repeat: "Dos o más visitas",
  week: "Vencen en 7 días",
  half: "Vencen en 15 días",
  month: "Vencen en 30 días",
  wallet: "Con pase activo",
  review: "En revisión",
  paused: "Suspendidos",
};
export type Segment = keyof typeof filters;
export function segment(value: unknown): Segment {
  return typeof value === "string" && Object.hasOwn(filters, value)
    ? (value as Segment)
    : "all";
}
export function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}
