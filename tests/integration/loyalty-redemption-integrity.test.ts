import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { Client } from "pg";

import { getSafeTestDatabaseUrl } from "../helpers/test-database";

test("TEFF Rewards financial redemption integrity", async (t) => {
  const client = new Client({
    connectionString: getSafeTestDatabaseUrl(),
  });

  const marker = `loyalty-redemption-test-${randomUUID()}`;

  let transactionStarted = false;
  let savepointNumber = 0;

  await client.connect();

  async function expectRejected(
    sql: string,
    params: unknown[],
    expectedCode: string,
  ) {
    const savepoint = `redemption_test_${++savepointNumber}`;

    await client.query(`SAVEPOINT ${savepoint}`);

    try {
      await assert.rejects(
        client.query(sql, params),
        (error: unknown) =>
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === expectedCode,
      );
    } finally {
      await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);

      await client.query(`RELEASE SAVEPOINT ${savepoint}`);
    }
  }

  try {
    await client.query("BEGIN");
    transactionStarted = true;

    const program = await client.query(`
      SELECT "status"
      FROM "LoyaltyProgram"
      WHERE "id" = 1
    `);

    assert.equal(program.rowCount, 1);
    assert.equal(program.rows[0].status, "DRAFT");

    async function createMember(suffix: string) {
      const customer = await client.query(
        `
        INSERT INTO "Customer" ("name")
        VALUES ($1)
        RETURNING "id"
        `,
        [`${marker}-${suffix}`],
      );

      const member = await client.query(
        `
        INSERT INTO "LoyaltyMember" (
          "customerId",
          "updatedAt"
        )
        VALUES ($1, CURRENT_TIMESTAMP)
        RETURNING "id"
        `,
        [customer.rows[0].id],
      );

      return {
        customerId: customer.rows[0].id as number,
        memberId: member.rows[0].id as number,
      };
    }

    const memberA = await createMember("customer-a");
    const memberB = await createMember("customer-b");

    const owner = await client.query(
      `
      INSERT INTO "User" (
        "email",
        "passwordHash",
        "name",
        "role",
        "active",
        "updatedAt"
      )
      VALUES (
        $1,
        'test-only-no-login',
        $2,
        'OWNER',
        false,
        CURRENT_TIMESTAMP
      )
      RETURNING "id"
      `,
      [`${marker}@example.invalid`, marker],
    );

    const ownerId = owner.rows[0].id;

    async function createReward(memberId: number, suffix: string) {
      const result = await client.query(
        `
        INSERT INTO "LoyaltyReward" (
          "memberId",
          "type",
          "discountPercent",
          "maximumDiscount",
          "minimumPurchase",
          "protectTechnicianCommissions",
          "programVersion",
          "requiredStamps",
          "earnedAt",
          "expiresAt",
          "validityDays",
          "idempotencyKey",
          "updatedAt"
        )
        VALUES (
          $1,
          'VISIT_MILESTONE',
          20,
          40000,
          60000,
          true,
          1,
          5,
          CURRENT_TIMESTAMP,
          CURRENT_TIMESTAMP + INTERVAL '60 days',
          60,
          $2,
          CURRENT_TIMESTAMP
        )
        RETURNING "id", "expiresAt"
        `,
        [memberId, `${marker}-${suffix}`],
      );

      return result.rows[0];
    }

    const rewardA = await createReward(memberA.memberId, "reward-a");

    const rewardB = await createReward(memberA.memberId, "reward-b");

    const foreignReward = await createReward(
      memberB.memberId,
      "foreign-reward",
    );

    async function createSale(subtotal: number, discount: number) {
      const result = await client.query(
        `
        INSERT INTO "Sale" (
          "subtotal",
          "discountTotal",
          "finalTotal"
        )
        VALUES ($1, $2, $3)
        RETURNING "id"
        `,
        [subtotal, discount, subtotal - discount],
      );

      return result.rows[0].id as number;
    }

    const saleA = await createSale(100000, 20000);
    const saleB = await createSale(100000, 20000);
    const saleC = await createSale(100000, 20000);
    const saleD = await createSale(100000, 20000);
    const saleE = await createSale(50000, 10000);
    const saleF = await createSale(300000, 40000);

    const saleIds = [saleA, saleB, saleC, saleD, saleE, saleF];

    const redemptionSql = `
      INSERT INTO "LoyaltyRedemption" (
        "memberId",
        "rewardId",
        "saleId",
        "redemptionDate",
        "eligibleSubtotal",
        "discountPercent",
        "maximumDiscount",
        "minimumPurchase",
        "discountAmount",
        "finalEligibleAmount",
        "protectedCommissionBaseAmount",
        "programVersion",
        "rewardExpiresAt",
        "recordedByUserId",
        "idempotencyKey",
        "updatedAt"
      )
      VALUES (
        $1, $2, $3, $4,
        $5, 20, 40000, 60000,
        $6, $7, $8, 1,
        $9, $10, $11,
        CURRENT_TIMESTAMP
      )
      RETURNING "id"
    `;

    function redemptionParams(input: {
      memberId: number;
      rewardId: number;
      rewardExpiresAt: Date;
      saleId: number;
      date: string;
      subtotal: number;
      discount: number;
      finalAmount?: number;
      protectedAmount?: number;
      suffix: string;
    }) {
      return [
        input.memberId,
        input.rewardId,
        input.saleId,
        input.date,
        input.subtotal,
        input.discount,
        input.finalAmount ?? input.subtotal - input.discount,
        input.protectedAmount ?? input.discount,
        input.rewardExpiresAt,
        ownerId,
        `${marker}-${input.suffix}`,
      ];
    }

    const base = {
      memberId: memberA.memberId,
      rewardId: rewardA.id,
      rewardExpiresAt: rewardA.expiresAt,
      saleId: saleA,
      date: "2026-11-25",
      subtotal: 100000,
      discount: 20000,
      suffix: "valid-redemption",
    };

    let redemptionId: number;

    await t.test("accepts a valid protected redemption", async () => {
      const result = await client.query(redemptionSql, redemptionParams(base));

      assert.equal(result.rowCount, 1);
      redemptionId = result.rows[0].id;
    });

    await t.test("rejects a second redemption on the same sale", async () => {
      await expectRejected(
        redemptionSql,
        redemptionParams({
          ...base,
          rewardId: rewardB.id,
          rewardExpiresAt: rewardB.expiresAt,
          date: "2026-11-26",
          suffix: "duplicate-sale",
        }),
        "23505",
      );
    });

    await t.test("rejects multiple daily redemptions", async () => {
      await expectRejected(
        redemptionSql,
        redemptionParams({
          ...base,
          rewardId: rewardB.id,
          rewardExpiresAt: rewardB.expiresAt,
          saleId: saleB,
          suffix: "duplicate-day",
        }),
        "23505",
      );
    });

    await t.test("rejects reuse of an already redeemed reward", async () => {
      await expectRejected(
        redemptionSql,
        redemptionParams({
          ...base,
          saleId: saleB,
          date: "2026-11-26",
          suffix: "duplicate-reward",
        }),
        "23505",
      );
    });

    await t.test("rejects redemption of another member's reward", async () => {
      await expectRejected(
        redemptionSql,
        redemptionParams({
          ...base,
          rewardId: foreignReward.id,
          rewardExpiresAt: foreignReward.expiresAt,
          saleId: saleC,
          date: "2026-11-26",
          suffix: "foreign-reward-redemption",
        }),
        "23503",
      );
    });

    const unusedRewardBase = {
      ...base,
      rewardId: rewardB.id,
      rewardExpiresAt: rewardB.expiresAt,
      saleId: saleC,
      date: "2026-11-26",
    };

    await t.test("rejects an incorrect discount amount", async () => {
      await expectRejected(
        redemptionSql,
        redemptionParams({
          ...unusedRewardBase,
          discount: 25000,
          suffix: "incorrect-discount",
        }),
        "23514",
      );
    });

    await t.test("rejects an incorrect final eligible amount", async () => {
      await expectRejected(
        redemptionSql,
        redemptionParams({
          ...unusedRewardBase,
          finalAmount: 85000,
          suffix: "incorrect-final",
        }),
        "23514",
      );
    });

    await t.test("rejects excessive commission protection", async () => {
      await expectRejected(
        redemptionSql,
        redemptionParams({
          ...unusedRewardBase,
          protectedAmount: 25000,
          suffix: "incorrect-protection",
        }),
        "23514",
      );
    });

    await t.test("rejects purchases below the redemption minimum", async () => {
      await expectRejected(
        redemptionSql,
        redemptionParams({
          ...unusedRewardBase,
          saleId: saleE,
          subtotal: 50000,
          discount: 10000,
          suffix: "below-minimum",
        }),
        "23514",
      );
    });

    await t.test("rejects discounts exceeding the approved cap", async () => {
      await expectRejected(
        redemptionSql,
        redemptionParams({
          ...unusedRewardBase,
          saleId: saleF,
          subtotal: 300000,
          discount: 60000,
          suffix: "above-cap",
        }),
        "23514",
      );
    });

    await t.test("accepts a correctly capped discount", async () => {
      const result = await client.query(
        redemptionSql,
        redemptionParams({
          ...unusedRewardBase,
          saleId: saleF,
          subtotal: 300000,
          discount: 40000,
          suffix: "valid-capped-discount",
        }),
      );

      assert.equal(result.rowCount, 1);
    });

    await t.test("protects immutable redemption amounts", async () => {
      await expectRejected(
        `
        UPDATE "LoyaltyRedemption"
        SET "discountAmount" = 15000
        WHERE "id" = $1
        `,
        [redemptionId],
        "55000",
      );
    });

    await t.test("accepts a valid redemption reversal", async () => {
      const result = await client.query(
        `
        UPDATE "LoyaltyRedemption"
        SET
          "status" = 'REVERSED',
          "reversedAt" = CURRENT_TIMESTAMP,
          "reversalReason" = 'Integration test',
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = $1
        RETURNING "status", "discountAmount"
        `,
        [redemptionId],
      );

      assert.equal(result.rows[0].status, "REVERSED");
      assert.equal(result.rows[0].discountAmount, 20000);
    });

    await t.test("allows reuse after a completed reversal", async () => {
      const result = await client.query(
        redemptionSql,
        redemptionParams({
          ...base,
          saleId: saleD,
          date: "2026-11-27",
          suffix: "restored-reward-redemption",
        }),
      );

      assert.equal(result.rowCount, 1);
    });

    await client.query("ROLLBACK");
    transactionStarted = false;

    await t.test("rolls back all financial test records", async () => {
      const result = await client.query(
        `
        SELECT
          (
            SELECT COUNT(*)::int
            FROM "LoyaltyRedemption"
            WHERE "idempotencyKey" LIKE $1
          ) AS redemptions,
          (
            SELECT COUNT(*)::int
            FROM "LoyaltyReward"
            WHERE "idempotencyKey" LIKE $1
          ) AS rewards,
          (
            SELECT COUNT(*)::int
            FROM "Customer"
            WHERE "name" LIKE $1
          ) AS customers,
          (
            SELECT COUNT(*)::int
            FROM "Sale"
            WHERE "id" = ANY($2::int[])
          ) AS sales,
          (
            SELECT COUNT(*)::int
            FROM "User"
            WHERE "id" = $3
          ) AS users
        `,
        [`${marker}%`, saleIds, ownerId],
      );

      assert.deepEqual(result.rows[0], {
        redemptions: 0,
        rewards: 0,
        customers: 0,
        sales: 0,
        users: 0,
      });
    });

    console.log("TEFF Rewards financial integrity tests completed.");
  } finally {
    try {
      if (transactionStarted) {
        await client.query("ROLLBACK");
      }
    } finally {
      await client.end();
    }
  }
});
