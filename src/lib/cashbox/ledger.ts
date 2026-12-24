import { historyQuery, movementLabels } from "./history";

export const ledgerLabels = {
  ...movementLabels,
  CASH_SALE: "Venta en efectivo",
} as const;

export type LedgerSource = "movement" | "sale";
type LedgerKey = { id: number; createdAt: Date; source: LedgerSource };

export function encodeLedgerCursor(row: LedgerKey) {
  return [row.createdAt.toISOString(), row.source, row.id].join("|");
}

export function parseLedgerCursor(value: string): LedgerKey | null {
  const [timestamp, source, rawId, extra] = value.split("|");
  const createdAt = new Date(timestamp);
  const id = Number(rawId);
  if (
    extra !== undefined ||
    (source !== "sale" && source !== "movement") ||
    !Number.isFinite(createdAt.getTime()) ||
    createdAt.toISOString() !== timestamp ||
    !/^[1-9]\d*$/.test(rawId ?? "") ||
    !Number.isSafeInteger(id) ||
    id > 2147483647
  ) return null;
  return { createdAt, source, id };
}

export function ledgerQuery(params: URLSearchParams) {
  const copy = new URLSearchParams(params);
  const token = copy.get("cursor") || "";
  const cursor = token && token !== "0" ? parseLedgerCursor(token) : null;
  if (token && token !== "0" && !cursor) return null;
  copy.delete("cursor");
  const cashOnly = copy.get("type") === "CASH_SALE";
  if (cashOnly) copy.delete("type");
  const base = historyQuery(copy);
  if (!base) return null;
  const saleNumber = /^(?:venta\s*)?#?\s*(\d+)$/i.exec(
    params.get("q")?.trim() ?? "",
  );
  const saleId = saleNumber ? Number(saleNumber[1]) : undefined;
  return {
    ...base,
    cursor,
    cashOnly,
    saleId:
      saleId && Number.isSafeInteger(saleId) && saleId <= 2147483647
        ? saleId
        : undefined,
  };
}

// Descending timestamp, then manual movement first, then descending ID.
// The source separates payment and movement IDs even if they overlap.
export function ledgerBoundary(cursor: LedgerKey | null, source: LedgerSource) {
  if (!cursor) return {};
  const older = { createdAt: { lt: cursor.createdAt } };
  const sameTime = { createdAt: cursor.createdAt };
  if (cursor.source === source) {
    return { OR: [older, { ...sameTime, id: { lt: cursor.id } }] };
  }
  return cursor.source === "movement"
    ? { OR: [older, sameTime] }
    : older;
}

export function mergeLedgerPage<T extends LedgerKey>(rows: T[], limit: number) {
  const ordered = [...rows].sort(
    (a, b) =>
      b.createdAt.getTime() - a.createdAt.getTime() ||
      (a.source === b.source ? b.id - a.id : a.source === "movement" ? -1 : 1),
  );
  const page = ordered.slice(0, limit);
  return {
    movements: page,
    nextCursor:
      ordered.length > limit ? encodeLedgerCursor(page[page.length - 1]) : null,
  };
}
