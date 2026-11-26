import type { Prisma } from "@/generated/prisma/client";

type NotificationOperationResult<T> =
  | {
      success: true;
      data: T;
    }
  | {
      success: false;
    };

// Isolate optional notification writes from
// essential loyalty and financial operations.
//
// The caller must already be inside a database
// transaction.
//
// Never perform external delivery here.
// Never execute concurrent notification operations
// using the same transaction client.

export async function runOptionalLoyaltyNotification<T>(
  tx: Prisma.TransactionClient,
  operation: () => Promise<T>,
): Promise<NotificationOperationResult<T>> {
  await tx.$executeRaw`
    SAVEPOINT loyalty_notification
  `;

  let data: T;

  try {
    data = await operation();
  } catch {
    // PostgreSQL requires a rollback to the
    // savepoint before the transaction can continue.

    await tx.$executeRaw`
      ROLLBACK TO SAVEPOINT loyalty_notification
    `;

    await tx.$executeRaw`
      RELEASE SAVEPOINT loyalty_notification
    `;

    // Never log notification content, phone
    // numbers or customer authentication data.

    console.warn("TEFF Rewards: Optional notification creation failed.");

    return {
      success: false,
    };
  }

  await tx.$executeRaw`
    RELEASE SAVEPOINT loyalty_notification
  `;

  return {
    success: true,
    data,
  };
}
