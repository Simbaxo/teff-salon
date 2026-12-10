import type { Prisma } from "@/generated/prisma/client";
import { LOYALTY_PROGRAM_ID } from "@/lib/loyalty/constants";
import { normalizeLoyaltyMemberLockIds } from "@/lib/loyalty/locks";
import { isLoyaltyWalletProviderEnabled } from "@/lib/loyalty/wallet-config";
import { scheduleLoyaltyWalletSync } from "@/lib/loyalty/wallet-sync-scheduler";

// Refund registration must not wait for optional
// Wallet synchronization advisory locks.
export async function scheduleRefundWalletSync(
  tx: Prisma.TransactionClient,
  input: {
    saleId: number;
    now: Date;
  },
) {
  if (
    !isLoyaltyWalletProviderEnabled("APPLE") &&
    !isLoyaltyWalletProviderEnabled("GOOGLE")
  ) {
    return {
      status: "DISABLED" as const,
      scheduledCount: 0,
    };
  }

  await tx.$executeRaw`
    SAVEPOINT refund_wallet_sync
  `;

  try {
    const programLock = await tx.$queryRaw<{ acquired: boolean }[]>`
      SELECT pg_try_advisory_xact_lock_shared(
        hashtext('teff-loyalty-program'),
        ${LOYALTY_PROGRAM_ID}::integer
      ) AS acquired
    `;

    if (!programLock[0]?.acquired) {
      throw new Error("WALLET_PROGRAM_LOCK_UNAVAILABLE");
    }

    // Use persisted loyalty associations instead of
    // assuming a sale belongs to only one customer.
    const sale = await tx.sale.findUnique({
      where: {
        id: input.saleId,
      },

      select: {
        loyaltyQualifyingVisits: {
          select: { memberId: true },
        },

        loyaltyStamps: {
          select: { memberId: true },
        },

        loyaltyRedemption: {
          select: { memberId: true },
        },
      },
    });

    if (!sale) {
      throw new Error("WALLET_REFUND_SALE_NOT_FOUND");
    }

    const memberIds = normalizeLoyaltyMemberLockIds([
      ...sale.loyaltyQualifyingVisits.map((visit) => visit.memberId),

      ...sale.loyaltyStamps.map((stamp) => stamp.memberId),

      ...(sale.loyaltyRedemption ? [sale.loyaltyRedemption.memberId] : []),
    ]);

    // Acquire membership locks in deterministic order.
    for (const memberId of memberIds) {
      const memberLock = await tx.$queryRaw<{ acquired: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(
          hashtext('teff-loyalty-member'),
          ${memberId}::integer
        ) AS acquired
      `;

      if (!memberLock[0]?.acquired) {
        throw new Error("WALLET_MEMBER_LOCK_UNAVAILABLE");
      }
    }

    let scheduledCount = 0;

    for (const memberId of memberIds) {
      const result = await scheduleLoyaltyWalletSync(tx, {
        memberId,
        now: input.now,
      });

      scheduledCount += result.scheduledCount;
    }

    await tx.$executeRaw`
      RELEASE SAVEPOINT refund_wallet_sync
    `;

    return {
      status: "COMPLETED" as const,
      scheduledCount,
    };
  } catch {
    // Roll back optional writes and locks acquired
    // after the savepoint without undoing the refund.
    await tx.$executeRaw`
      ROLLBACK TO SAVEPOINT refund_wallet_sync
    `;

    await tx.$executeRaw`
      RELEASE SAVEPOINT refund_wallet_sync
    `;

    console.warn("TEFF Rewards: Refund Wallet synchronization deferred.");

    return {
      status: "DEFERRED" as const,
      scheduledCount: 0,
    };
  }
}
