import { addTeffDays } from "../datetime";
export const metrics = {
  sales: "Ventas de servicios",
  extra: "Meta extra",
  reviews: "Reseñas de 5 estrellas",
  ticket: "Ticket promedio",
  members: "Inscripciones TEFF Rewards",
  manual: "Personalizada",
};
export type Rule = {
  kind: keyof typeof metrics;
  label: string;
  target: number;
  bonus: number;
  enabled: boolean;
  manual: boolean;
  value: number;
};
export type Plan = {
  start: string;
  end: string;
  closed: string[];
  rating: number;
  rules: Rule[];
};
export type Facts = {
  sales: number;
  count: number;
  stars: number;
  reviews: number;
  five: number;
  members: number;
};
export function validMonth(m: unknown): m is string {
  return typeof m === "string" && /^20\d\d-(0[1-9]|1[0-2])$/.test(m);
}
export function bounds(month: string) {
  const [y, m] = month.split("-").map(Number);
  return {
    start: month + "-01",
    end: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10),
  };
}
export function rule(kind: Rule["kind"], target = 1, bonus = 0): Rule {
  return {
    kind,
    label: metrics[kind],
    target,
    bonus,
    enabled: true,
    manual: kind === "manual",
    value: 0,
  };
}
export function december(): Plan {
  return {
    ...bounds("2026-12"),
    closed: [],
    rating: 4.8,
    rules: [
      rule("sales", 18000000, 100000),
      rule("extra", 20000000, 50000),
      rule("reviews", 30, 100000),
      rule("ticket", 130000, 50000),
    ],
  };
}
export function copyPlan(plan: Plan, month: string): Plan {
  return {
    ...plan,
    ...bounds(month),
    closed: [],
    rules: plan.rules.map((r) => ({ ...r, value: 0 })),
  };
}
export function days(p: Plan) {
  const result: string[] = [];
  for (let d = p.start; d <= p.end; d = addTeffDays(d, 1)) result.push(d);
  return result;
}
const int = (n: unknown, min = 0) =>
  typeof n === "number" &&
  Number.isSafeInteger(n) &&
  n >= min &&
  n <= 1_000_000_000;
export function validPlan(month: string, p: Plan) {
  if (!validMonth(month) || !p || typeof p !== "object") return false;
  const b = bounds(month);
  if (
    ![p.start, p.end].every(
      (d) =>
        typeof d === "string" &&
        /^\d{4}-\d\d-\d\d$/.test(d) &&
        d >= b.start &&
        d <= b.end,
    ) ||
    p.start > p.end
  )
    return false;
  const dates = days(p);
  if (
    !Array.isArray(p.closed) ||
    p.closed.length >= dates.length ||
    new Set(p.closed).size !== p.closed.length ||
    !p.closed.every((d) => dates.includes(d))
  )
    return false;
  if (
    !Number.isFinite(p.rating) ||
    p.rating < 1 ||
    p.rating > 5 ||
    !Number.isInteger(p.rating * 10) ||
    !Array.isArray(p.rules) ||
    p.rules.length > 12 ||
    !p.rules.length
  )
    return false;
  if (
    !p.rules.every(
      (r) =>
        r &&
        typeof r.kind === "string" &&
        Object.hasOwn(metrics, r.kind) &&
        typeof r.label === "string" &&
        r.label.trim() &&
        r.label.length <= 60 &&
        int(r.target, 1) &&
        int(r.bonus) &&
        int(r.value) &&
        typeof r.enabled === "boolean" &&
        typeof r.manual === "boolean" &&
        (r.kind !== "manual" || r.manual) &&
        (r.kind !== "reviews" || !r.manual),
    )
  )
    return false;
  const fixed = p.rules.filter((r) => r.kind !== "manual");
  const base = fixed.find((r) => r.kind === "sales"),
    extra = fixed.find((r) => r.kind === "extra");
  return (
    new Set(fixed.map((r) => r.kind)).size === fixed.length &&
    (!base || !extra || extra.target > base.target)
  );
}
export function progress(p: Plan, f: Facts, today: string) {
  const working = days(p).filter((d) => !p.closed.includes(d)),
    remaining = working.filter((d) => d >= today).length;
  const elapsed = working.length - remaining;
  const used = elapsed + Number(working.includes(today));
  const projected = used ? Math.round((f.sales * working.length) / used) : 0;
  const rows = p.rules
    .filter((r) => r.enabled)
    .map((r) => {
      const value = r.manual
        ? r.value
        : r.kind === "reviews"
          ? f.five
          : r.kind === "ticket"
            ? f.sales / (f.count || 1)
            : r.kind === "members"
              ? f.members
              : f.sales;
      const met =
        value >= r.target &&
        (r.kind !== "reviews" ||
          (f.reviews > 0 &&
            f.stars * 10 >= Math.round(p.rating * 10) * f.reviews));
      const left = Math.max(0, Math.ceil(r.target - value));
      return {
        ...r,
        value,
        met,
        left,
        percent: Math.min(100, Math.floor((100 * value) / r.target)),
        daily: remaining ? Math.ceil(left / remaining) : 0,
        behind: projected < r.target,
      };
    });
  return {
    rows,
    remaining,
    projected,
    maximum: rows.reduce((s, r) => s + r.bonus, 0),
    earned: rows.reduce((s, r) => s + (r.met ? r.bonus : 0), 0),
  };
}
