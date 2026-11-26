import type { Prisma } from "@/generated/prisma/client";

import { appendLoyaltyAudit } from "./audit-repository";

import { loadLoyaltyProgram } from "./program-repository";

const BATCH_SIZE = 100;

export async function expireUnclaimedHistoricalCredits(
  tx: Prisma.TransactionClient,
  now: Date,
) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_INVALID_HISTORICAL_EXPIRATION_TIMESTAMP");
  }

  const result = {
    expiredCredits: 0,
    hasMore: false,
  };

  // Keep historical credit writes restricted
  // to our isolated local test environment.

  if (
    process.env.NODE_ENV !== "development" &&
    process.env.NODE_ENV !== "test"
  ) {
    return result;
  }

  const url = new URL(process.env.DATABASE_URL ?? "");

  if (
    url.protocol !== "postgresql:" ||
    url.hostname !== "127.0.0.1" ||
    url.port !== "5433" ||
    url.username !== "teff_local" ||
    url.pathname !== "/teff_rewards_history_test"
  ) {
    return result;
  }

  const databases = await tx.$queryRaw<{ database: string }[]>`
    SELECT current_database() AS database
  `;

  if (
    databases.length !== 1 ||
    databases[0].database !== "teff_rewards_history_test"
  ) {
    throw new Error("LOYALTY_HISTORICAL_DATABASE_BOUNDARY");
  }

  // An exclusive program lock prevents
  // concurrent enrollment credit application.

  const configuration = await loadLoyaltyProgram(tx, "EXCLUSIVE");

  if (!configuration.success) {
    return result;
  }

  const program = configuration.data;

  if (program.status === "DRAFT" || !program.launchedAt) {
    return result;
  }

  const batch = await tx.loyaltyHistoricalImport.findFirst({
    where: {
      programId: program.id,
      status: "APPROVED",

      claimExpiresAt: {
        lte: now,
      },
    },
  });

  if (!batch) {
    return result;
  }

  // Do not expire an import with inconsistent
  // approval or launch information.

  if (
    !program.historicalImportedAt ||
    program.historicalImportedAt.getTime() !== batch.approvedAt.getTime()
  ) {
    throw new Error("LOYALTY_HISTORICAL_APPROVAL_MISMATCH");
  }

  // Only expire credits belonging to customers
  // who did not enroll before the claim deadline.
  //
  // Preserve timely enrollment claims that
  // require delayed administrative processing.

  const credits = await tx.loyaltyHistoricalCredit.findMany({
    where: {
      importId: batch.id,
      status: "PENDING",

      customer: {
        OR: [
          {
            loyaltyMember: {
              is: null,
            },
          },
          {
            loyaltyMember: {
              is: {
                enrolledAt: {
                  gte: batch.claimExpiresAt,
                },
              },
            },
          },
        ],
      },
    },

    select: {
      id: true,
      customerId: true,
      saleId: true,
    },

    orderBy: {
      id: "asc",
    },

    take: BATCH_SIZE + 1,
  });

  result.hasMore = credits.length > BATCH_SIZE;

  for (const credit of credits.slice(0, BATCH_SIZE)) {
    const updated = await tx.loyaltyHistoricalCredit.updateMany({
      where: {
        id: credit.id,
        importId: batch.id,
        status: "PENDING",

        memberId: null,
        stampId: null,
        qualifyingVisitId: null,
        appliedAt: null,
      },

      data: {
        status: "EXPIRED",
        expiredAt: now,
      },
    });

    if (updated.count !== 1) {
      throw new Error("LOYALTY_HISTORICAL_EXPIRATION_CONFLICT");
    }

    const audit = await appendLoyaltyAudit(tx, {
      action: "HISTORICAL_IMPORT",

      entityType: "LoyaltyHistoricalCredit",
      entityId: credit.id,

      description: "Crédito histórico vencido por plazo de inscripción.",

      previousState: {
        status: "PENDING",
      },

      newState: {
        status: "EXPIRED",
        expiredAt: now.toISOString(),
      },

      metadata: {
        operation: "EXPIRE",
        importId: batch.id,
        customerId: credit.customerId,
        saleId: credit.saleId,
      },

      programVersion: program.version,

      idempotencyKey: `loyalty-audit:historical-credit-expired:${credit.id}`,
    });

    if (audit.duplicate) {
      throw new Error("LOYALTY_HISTORICAL_EXPIRATION_AUDIT_CONFLICT");
    }

    result.expiredCredits += 1;
  }

  return result;
}
