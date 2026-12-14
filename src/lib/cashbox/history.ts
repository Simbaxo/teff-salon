import { addTeffDays, getTeffDayStart } from "../datetime";

export const movementLabels = {
  OWNER_WITHDRAWAL: "Retiro del propietario",
  BANK_DEPOSIT: "Consignación bancaria",
  CASH_EXPENSE: "Gasto en efectivo",
  TECHNICIAN_LOAN: "Préstamo a técnica",
  CASH_ADJUSTMENT_IN: "Ajuste de entrada",
  CASH_ADJUSTMENT_OUT: "Ajuste de salida",
  REVERSAL: "Reversión",
} as const;

function validDay(day: string) {
  return (
    /^[1-9]\d{3}-\d{2}-\d{2}$/.test(day) &&
    day < "9999-12-31" &&
    Number.isFinite(getTeffDayStart(day).getTime()) &&
    addTeffDays(day, 0) === day
  );
}

export function historyQuery(params: URLSearchParams) {
  const from = params.get("from") || "";
  const to = params.get("to") || "";
  const q = params.get("q")?.trim() || "";
  const type = params.get("type") || "";
  const cursor = Number(params.get("cursor") ?? 0);
  const limit = Number(params.get("limit") ?? 50);
  if (
    (from && !validDay(from)) ||
    (to && !validDay(to)) ||
    (from && to && from > to) ||
    q.length > 100 ||
    (type && !Object.hasOwn(movementLabels, type)) ||
    !Number.isSafeInteger(cursor) ||
    cursor < 0 ||
    cursor > 2147483647 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 50
  )
    return null;
  return {
    limit,
    paging: {
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    },
    dates: {
      createdAt: {
        ...(from ? { gte: getTeffDayStart(from) } : {}),
        ...(to ? { lt: getTeffDayStart(addTeffDays(to, 1)) } : {}),
      },
    },
    type: type ? (type as keyof typeof movementLabels) : undefined,
    search: q
      ? { contains: q.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const }
      : undefined,
  };
}
