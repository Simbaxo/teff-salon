import assert from "node:assert/strict";

import { PrismaClient, Prisma } from "../../../src/generated/prisma/client";

import { PrismaPg } from "@prisma/adapter-pg";

import { runOptionalLoyaltyNotification } from "../../../src/lib/loyalty/notification-safety";

// Strict isolated database protection.

assert.equal(process.env.NODE_ENV, "test");

const connectionString = process.env.DATABASE_URL;

assert.ok(connectionString);

const databaseUrl = new URL(connectionString);

assert.equal(databaseUrl.protocol, "postgresql:");
assert.equal(databaseUrl.hostname, "127.0.0.1");
assert.equal(databaseUrl.port, "5433");
assert.equal(databaseUrl.pathname, "/teff_rewards_history_test");
assert.equal(databaseUrl.username, "teff_local");
assert.equal(databaseUrl.search, "?sslmode=disable");

const prisma = new PrismaClient({
  adapter: new PrismaPg({
    connectionString,
  }),
});

async function main() {
  const identity = await prisma.$queryRaw<{ database: string }[]>`
    SELECT current_database() AS database
  `;

  assert.equal(identity[0].database, "teff_rewards_history_test");

  await prisma.$transaction(
    async (tx) => {
      // Transaction-local table.
      // Automatically removed on commit.

      await tx.$executeRaw`
        CREATE TEMP TABLE notification_safety_check (
          id INTEGER PRIMARY KEY
        ) ON COMMIT DROP
      `;

      await tx.$executeRaw`
        INSERT INTO notification_safety_check (id)
        VALUES (1)
      `;

      let databaseErrorTriggered = false;

      const failed = await runOptionalLoyaltyNotification(tx, async () => {
        await tx.$executeRaw`
              INSERT INTO notification_safety_check (id)
              VALUES (2)
            `;

        // Intentionally violate the primary key.

        try {
          await tx.$executeRaw`
                INSERT INTO notification_safety_check (id)
                VALUES (1)
              `;
        } catch (error) {
          databaseErrorTriggered = true;
          throw error;
        }
      });

      assert.equal(databaseErrorTriggered, true);
      assert.equal(failed.success, false);

      const recovered = await tx.$queryRaw<{ id: number }[]>`
        SELECT id
        FROM notification_safety_check
        ORDER BY id
      `;

      assert.deepEqual(recovered, [{ id: 1 }]);

      console.log("PASS: Failed optional writes rolled back.");

      const successful = await runOptionalLoyaltyNotification(tx, async () => {
        await tx.$executeRaw`
              INSERT INTO notification_safety_check (id)
              VALUES (3)
            `;

        return "success";
      });

      assert.deepEqual(successful, {
        success: true,
        data: "success",
      });

      await tx.$executeRaw`
        INSERT INTO notification_safety_check (id)
        VALUES (4)
      `;

      const final = await tx.$queryRaw<{ id: number }[]>`
        SELECT id
        FROM notification_safety_check
        ORDER BY id
      `;

      assert.deepEqual(final, [{ id: 1 }, { id: 3 }, { id: 4 }]);

      console.log("PASS: Successful optional writes preserved.");

      console.log("PASS: Surrounding transaction remains functional.");
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,

      maxWait: 5000,
      timeout: 30000,
    },
  );

  console.log("PASS: Transaction committed successfully.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
