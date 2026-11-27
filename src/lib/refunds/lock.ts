import type { Prisma } from "@/generated/prisma/client";

// Serialize refund operations for the same sale.
// All refund writers must acquire this lock before
// checking balances or changing refund state.

export async function lockSaleRefund(
  tx: Prisma.TransactionClient,
  saleId: number,
): Promise<void> {
  if (!Number.isSafeInteger(saleId) || saleId <= 0 || saleId > 2_147_483_647) {
    throw new Error("INVALID_REFUND_SALE_ID");
  }

  await tx.$queryRaw`
    SELECT pg_advisory_xact_lock(
      hashtext('teff-sale-refunds'),
      ${saleId}::integer
    )::text
  `;
}
