import assert from "node:assert/strict";

import { PrismaClient, Prisma } from "../../../src/generated/prisma/client";

import { PrismaPg } from "@prisma/adapter-pg";

import { loadLoyaltyProgram } from "../../../src/lib/loyalty/program-repository";

import { lockLoyaltyMember } from "../../../src/lib/loyalty/locks";

import { recordLoyaltyReviewCase } from "../../../src/lib/loyalty/review-case-repository";

import { resolveLoyaltyReviewCase } from "../../../src/lib/loyalty/review-resolution";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("STOP: Local database URL missing.");
}

const databaseUrl = new URL(connectionString);

// Strict local database protection.

assert.equal(databaseUrl.protocol, "postgresql:");
assert.equal(databaseUrl.hostname, "127.0.0.1");
assert.equal(databaseUrl.port, "5433");
assert.equal(databaseUrl.pathname, "/teff_rewards_test");
assert.equal(databaseUrl.username, "teff_local");
assert.equal(databaseUrl.search, "?sslmode=disable");

const prisma = new PrismaClient({
  adapter: new PrismaPg({
    connectionString,
  }),
});

const reason =
  "[LOCAL TEST ONLY] Simulación de verificación de reembolso de bienvenida. No se ha efectuado ningún reembolso financiero.";

async function main() {
  const identity = await prisma.$queryRaw<{ database: string }[]>`
    SELECT current_database() AS database
  `;

  assert.equal(identity[0].database, "teff_rewards_test");

  console.log("PASS: Local PostgreSQL verified.");
  console.log("Neon: NOT USED");

  const result = await prisma.$transaction(
    async (tx) => {
      const program = await loadLoyaltyProgram(tx, "SHARED");

      assert.ok(program.success);

      // Reuse an active synthetic OWNER account.

      const owner = await tx.user.findFirst({
        where: {
          role: "OWNER",
          active: true,
          email: {
            startsWith: "rewards-test-",
            endsWith: "@example.invalid",
          },
        },

        select: {
          id: true,
        },
      });

      assert.ok(owner, "STOP: Synthetic OWNER not found.");

      // Reuse the latest welcome redemption
      // processed by an existing test account.

      const redemption = await tx.loyaltyRedemption.findFirst({
        where: {
          status: "COMPLETED",
          reversedAt: null,

          reward: {
            is: {
              type: "WELCOME",
            },
          },

          recordedBy: {
            is: {
              email: {
                startsWith: "rewards-test-",
                endsWith: "@example.invalid",
              },
            },
          },
        },

        orderBy: {
          id: "desc",
        },

        include: {
          member: {
            include: {
              customer: true,
            },
          },
        },
      });

      assert.ok(redemption, "STOP: Synthetic welcome redemption not found.");

      await lockLoyaltyMember(tx, redemption.memberId);

      const existingCase = await tx.loyaltyReviewCase.findFirst({
        where: {
          reason,

          redemptionId: redemption.id,
        },
      });

      if (existingCase) {
        return {
          caseId: existingCase.id,
          customer: redemption.member.customer.name,
          saleId: redemption.saleId,
          ownerId: owner.id,
          duplicate: true,
        };
      }

      const result = await recordLoyaltyReviewCase(tx, {
        memberId: redemption.memberId,
        saleId: redemption.saleId,

        rewardId: redemption.rewardId,
        redemptionId: redemption.id,

        type: "WELCOME_REFUND_VERIFICATION",

        reason,

        // Simulated correction context only.
        // This does not execute a refund.

        correctedEligibleAmount: 0,
        fullyRefunded: true,

        programVersion: program.data.version,
        actorUserId: owner.id,

        now: new Date(),
      });

      assert.equal(result.record.status, "PENDING");

      const audit = await tx.loyaltyAuditLog.findUnique({
        where: {
          idempotencyKey: `loyalty-audit:review-required:${result.record.id}`,
        },
      });

      assert.ok(audit);
      assert.equal(audit.action, "REVIEW_REQUIRED");

      return {
        caseId: result.record.id,
        customer: redemption.member.customer.name,
        saleId: redemption.saleId,
        ownerId: owner.id,
        duplicate: result.duplicate,
      };
    },

    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,

      timeout: 15000,
    },
  );

  console.log("PASS: Review case and audit exist.");

  // Verify that even an authorized OWNER
  // cannot close the case without evidence.

  await assert.rejects(
    prisma.$transaction(async (tx) => {
      const program = await loadLoyaltyProgram(tx, "SHARED");

      assert.ok(program.success);

      const review = await tx.loyaltyReviewCase.findUniqueOrThrow({
        where: {
          id: result.caseId,
        },
      });

      assert.notEqual(review.memberId, null);

      await lockLoyaltyMember(tx, review.memberId!);

      await resolveLoyaltyReviewCase(tx, {
        caseId: review.id,
        actorUserId: result.ownerId,

        status: "RESOLVED",

        resolutionNote: "LOCAL TEST: Verify protected closure.",

        now: new Date(),
      });
    }),

    /LOYALTY_REVIEW_CLOSURE_VERIFICATION_REQUIRED/,
  );

  const finalCase = await prisma.loyaltyReviewCase.findUniqueOrThrow({
    where: {
      id: result.caseId,
    },
  });

  assert.equal(finalCase.status, "PENDING");
  assert.equal(finalCase.resolvedAt, null);
  assert.equal(finalCase.resolvedByUserId, null);

  console.log("PASS: Unverified closure blocked.");
  console.log("PASS: Case remains pending.");

  console.log("\nLOCAL TEST CASE");

  console.table({
    caseId: result.caseId,
    customer: result.customer,
    saleId: result.saleId,
    reused: result.duplicate,
  });

  console.log(`\nhttp://localhost:3102/admin/rewards/reviews/${result.caseId}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
