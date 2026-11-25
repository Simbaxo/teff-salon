import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { Client } from "pg";

import { getSafeTestDatabaseUrl } from "../helpers/test-database";

test("TEFF Rewards database integrity", async (t) => {
  const connectionString = getSafeTestDatabaseUrl();
  const client = new Client({ connectionString });
  const marker = `loyalty-test-${randomUUID()}`;

  await client.connect();

  let transactionStarted = false;
  let savepointNumber = 0;

  // Verify that PostgreSQL rejects an operation with
  // the expected SQLSTATE, then restore the transaction.
  async function expectRejected(
    sql: string,
    params: unknown[],
    expectedCode: string,
  ) {
    const savepoint = `loyalty_test_${++savepointNumber}`;

    await client.query(`SAVEPOINT ${savepoint}`);

    try {
      await assert.rejects(client.query(sql, params), (error: unknown) => {
        return (
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === expectedCode
        );
      });
    } finally {
      await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
      await client.query(`RELEASE SAVEPOINT ${savepoint}`);
    }
  }

  try {
    await client.query("BEGIN");
    transactionStarted = true;

    const programResult = await client.query(`
      SELECT "id", "status", "version"
      FROM "LoyaltyProgram"
      WHERE "id" = 1
    `);

    assert.equal(programResult.rowCount, 1);
    assert.equal(programResult.rows[0].status, "DRAFT");

    const customerA = await client.query(
      `
      INSERT INTO "Customer" ("name")
      VALUES ($1)
      RETURNING "id"
      `,
      [`${marker}-customer-a`],
    );

    const customerB = await client.query(
      `
      INSERT INTO "Customer" ("name")
      VALUES ($1)
      RETURNING "id"
      `,
      [`${marker}-customer-b`],
    );

    const customerAId = customerA.rows[0].id;
    const customerBId = customerB.rows[0].id;

    const memberA = await client.query(
      `
      INSERT INTO "LoyaltyMember" (
        "customerId", "updatedAt"
      )
      VALUES ($1, CURRENT_TIMESTAMP)
      RETURNING "id"
      `,
      [customerAId],
    );

    const memberB = await client.query(
      `
      INSERT INTO "LoyaltyMember" (
        "customerId", "updatedAt"
      )
      VALUES ($1, CURRENT_TIMESTAMP)
      RETURNING "id"
      `,
      [customerBId],
    );

    const memberAId = memberA.rows[0].id;
    const memberBId = memberB.rows[0].id;

    await t.test("rejects a second program configuration", async () => {
      await expectRejected(
        `
        INSERT INTO "LoyaltyProgram" ("id", "updatedAt")
        VALUES (2, CURRENT_TIMESTAMP)
        `,
        [],
        "23514",
      );
    });

    await t.test("rejects duplicate customer membership", async () => {
      await expectRejected(
        `
        INSERT INTO "LoyaltyMember" (
          "customerId", "updatedAt"
        )
        VALUES ($1, CURRENT_TIMESTAMP)
        `,
        [customerAId],
        "23505",
      );
    });

    const stampSql = `
      INSERT INTO "LoyaltyStamp" (
        "memberId",
        "source",
        "visitDate",
        "qualifyingAmount",
        "minimumQualifyingPurchase",
        "programVersion",
        "earnedAt",
        "idempotencyKey",
        "updatedAt"
      )
      VALUES (
        $1,
        'MANUAL_ADJUSTMENT',
        $2,
        60000,
        60000,
        1,
        CURRENT_TIMESTAMP,
        $3,
        CURRENT_TIMESTAMP
      )
      RETURNING "id"
    `;

    const stamp = await client.query(stampSql, [
      memberAId,
      "2026-11-25",
      `${marker}-stamp`,
    ]);

    const stampId = stamp.rows[0].id;

    await t.test("rejects duplicate daily stamps", async () => {
      await expectRejected(
        stampSql,
        [memberAId, "2026-11-25", `${marker}-duplicate-stamp`],
        "23505",
      );
    });

    await t.test("rejects invalid calendar date format", async () => {
      await expectRejected(
        stampSql,
        [memberAId, "2026-1-01", `${marker}-invalid-date`],
        "23514",
      );
    });

    const rewardSql = `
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
        $2::"LoyaltyRewardType",
        $3,
        $4,
        60000,
        true,
        1,
        $5,
        CURRENT_TIMESTAMP,
        CURRENT_TIMESTAMP + ($6::int * INTERVAL '1 day'),
        $6,
        $7,
        CURRENT_TIMESTAMP
      )
      RETURNING "id"
    `;

    const rewardA = await client.query(rewardSql, [
      memberAId,
      "VISIT_MILESTONE",
      20,
      40000,
      5,
      60,
      `${marker}-reward-a`,
    ]);

    const rewardB = await client.query(rewardSql, [
      memberBId,
      "VISIT_MILESTONE",
      20,
      40000,
      5,
      60,
      `${marker}-reward-b`,
    ]);

    const rewardAId = rewardA.rows[0].id;
    const rewardBId = rewardB.rows[0].id;

    await t.test("rejects cross-customer reward assignment", async () => {
      await expectRejected(
        `
        UPDATE "LoyaltyStamp"
        SET "rewardId" = $1
        WHERE "id" = $2
        `,
        [rewardBId, stampId],
        "23503",
      );
    });

    await client.query(rewardSql, [
      memberAId,
      "WELCOME",
      10,
      20000,
      0,
      30,
      `${marker}-welcome`,
    ]);

    await t.test("rejects a second welcome reward", async () => {
      await expectRejected(
        rewardSql,
        [memberAId, "WELCOME", 10, 20000, 0, 30, `${marker}-duplicate-welcome`],
        "23505",
      );
    });

    await t.test("rejects invalid reward percentages", async () => {
      await expectRejected(
        rewardSql,
        [memberAId, "MANUAL", 101, 40000, 0, 60, `${marker}-invalid-reward`],
        "23514",
      );
    });

    await t.test("protects issued reward terms", async () => {
      await expectRejected(
        `
        UPDATE "LoyaltyReward"
        SET "maximumDiscount" = 50000
        WHERE "id" = $1
        `,
        [rewardAId],
        "55000",
      );
    });

    const audit = await client.query(
      `
      INSERT INTO "LoyaltyAuditLog" (
        "programId",
        "memberId",
        "action",
        "entityType",
        "entityId",
        "description",
        "programVersion",
        "idempotencyKey"
      )
      VALUES (
        1,
        $1,
        'MEMBER_ENROLLED',
        'LoyaltyMember',
        $1,
        'Database integrity test',
        1,
        $2
      )
      RETURNING "id"
      `,
      [memberAId, `${marker}-audit`],
    );

    const auditId = audit.rows[0].id;

    await t.test("rejects audit record updates", async () => {
      await expectRejected(
        `
        UPDATE "LoyaltyAuditLog"
        SET "description" = 'Modified'
        WHERE "id" = $1
        `,
        [auditId],
        "55000",
      );
    });

    await t.test("rejects audit record deletion", async () => {
      await expectRejected(
        `
        DELETE FROM "LoyaltyAuditLog"
        WHERE "id" = $1
        `,
        [auditId],
        "55000",
      );
    });

    await t.test("accepts a valid reward lifecycle update", async () => {
      const result = await client.query(
        `
        UPDATE "LoyaltyReward"
        SET
          "status" = 'REVOKED',
          "revokedAt" = CURRENT_TIMESTAMP,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = $1
        RETURNING "status"
        `,
        [rewardAId],
      );

      assert.equal(result.rows[0].status, "REVOKED");
    });

    await client.query("ROLLBACK");
    transactionStarted = false;

    await t.test("rolls back all test records", async () => {
      const result = await client.query(
        `
        SELECT
          (
            SELECT COUNT(*)::int
            FROM "Customer"
            WHERE "name" LIKE $1
          ) AS customers,
          (
            SELECT COUNT(*)::int
            FROM "LoyaltyStamp"
            WHERE "idempotencyKey" LIKE $1
          ) AS stamps,
          (
            SELECT COUNT(*)::int
            FROM "LoyaltyReward"
            WHERE "idempotencyKey" LIKE $1
          ) AS rewards,
          (
            SELECT COUNT(*)::int
            FROM "LoyaltyAuditLog"
            WHERE "idempotencyKey" LIKE $1
          ) AS audits
        `,
        [`${marker}%`],
      );

      assert.equal(result.rows[0].customers, 0);
      assert.equal(result.rows[0].stamps, 0);
      assert.equal(result.rows[0].rewards, 0);
      assert.equal(result.rows[0].audits, 0);
    });

    console.log("TEFF Rewards database integrity tests completed.");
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
