import type { TechnicianSalesCheck } from "@/generated/prisma/client";
export function checklist(
  keys: { employeeId: number; fingerprint: string }[],
  rows: TechnicianSalesCheck[],
) {
  return keys.map(({ employeeId, fingerprint }) => {
    const row = rows.find((r) => r.employeeId === employeeId);
    return {
      employeeId,
      verified: !!row?.verified && row.fingerprint === fingerprint,
      changed: !!row && row.fingerprint !== fingerprint,
      note: row?.note ?? "",
      by: row?.reviewerName ?? "",
      version: row?.updatedAt.toISOString() ?? "",
    };
  });
}
