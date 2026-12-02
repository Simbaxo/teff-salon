import assert from "node:assert/strict";

import { Prisma, PrismaClient } from "../../../src/generated/prisma/client";

import { PrismaPg } from "@prisma/adapter-pg";

import { loadLoyaltyProgram } from "../../../src/lib/loyalty/program-repository";

import { loadLoyaltyReminderCandidates } from "../../../src/lib/loyalty/notification-reminder-candidates";

import { processLoyaltyReminderCandidate } from "../../../src/lib/loyalty/notification-reminder-processing";

import type { LoyaltyReminderType } from "../../../src/lib/loyalty/notification-reminder-timing";

assert.equal(process.env.NODE_ENV, "test");

const connectionString = process.env.DATABASE_URL;

assert.ok(connectionString);

const url = new URL(connectionString);

assert.equal(url.protocol, "postgresql:");
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.port, "5433");
assert.equal(url.username, "teff_local");
assert.equal(url.pathname, "/teff_rewards_history_test");
assert.equal(url.search, "?sslmode=disable");

const prisma = new PrismaClient({
  adapter: new PrismaPg({
    connectionString,
  }),
});

const scenarios: {
  type: LoyaltyReminderType;
  now: Date;
  memberId: number;
  rewardId: number | null;
  outsideWindowAt: Date;
}[] = [
  {
    type: "REWARD_EXPIRING_7_DAYS",
    now: new Date("2026-12-21T09:00:00-05:00"),
    memberId: 18,
    rewardId: 9,
    outsideWindowAt: new Date("2026-12-25T09:00:00-05:00"),
  },
  {
    type: "REWARD_EXPIRING_1_DAY",
    now: new Date("2026-12-25T09:00:00-05:00"),
    memberId: 18,
    rewardId: 9,
    outsideWindowAt: new Date("2026-12-24T09:00:00-05:00"),
  },
  {
    type: "STAMPS_EXPIRING_30_DAYS",
    now: new Date("2027-11-05T09:00:00-05:00"),
    memberId: 1,
    rewardId: null,
    outsideWindowAt: new Date("2027-10-24T09:00:00-05:00"),
  },
];

const rollback = new Error("LOCAL_VERIFICATION_ROLLBACK");

async function main() {
  const identity = await prisma.$queryRaw<{ database: string }[]>`
    SELECT current_database() AS database
  `;

  assert.equal(identity[0].database, "teff_rewards_history_test");

  try {
    await prisma.$transaction(
      async (tx) => {
        const configuration = await loadLoyaltyProgram(tx, "EXCLUSIVE");

        assert.ok(configuration.success);

        assert.equal(configuration.data.status, "ACTIVE");

        assert.equal(configuration.data.version, 7);

        assert.equal(configuration.data.whatsappNotificationsEnabled, false);

        // Temporary settings. Everything is
        // rolled back at the end of verification.

        await tx.loyaltyProgram.update({
          where: { id: 1 },
          data: {
            digitalNotificationsEnabled: true,
            whatsappNotificationsEnabled: false,
          },
        });

        for (const scenario of scenarios) {
          const configuration = await loadLoyaltyProgram(tx, "SHARED");

          assert.ok(configuration.success);

          const page = await loadLoyaltyReminderCandidates(tx, {
            program: configuration.data,
            type: scenario.type,
            now: scenario.now,
          });

          const candidate = page.candidates.find(
            (item) =>
              item.memberId === scenario.memberId &&
              item.rewardId === scenario.rewardId,
          );

          assert.ok(candidate, `Candidate missing: ${scenario.type}`);

          const result = await processLoyaltyReminderCandidate(tx, {
            candidate,
            now: scenario.now,
          });

          assert.equal(result.status, "CREATED", result.reason ?? undefined);

          assert.equal(result.digitalCardCount, 1);
          assert.equal(result.whatsappCount, 0);

          console.log(`PASS: ${scenario.type} created.`);

          const duplicate = await processLoyaltyReminderCandidate(tx, {
            candidate,
            now: scenario.now,
          });

          assert.equal(duplicate.status, "DUPLICATE");
          assert.equal(duplicate.createdCount, 0);

          console.log(`PASS: ${scenario.type} duplicate prevented.`);

          const outsideWindow = await processLoyaltyReminderCandidate(tx, {
            candidate,
            now: scenario.outsideWindowAt,
          });

          assert.equal(outsideWindow.status, "SKIPPED");
          assert.equal(outsideWindow.createdCount, 0);

          console.log(`PASS: ${scenario.type} outside window skipped.`);
        }

        // Intentionally roll back all fixture writes.

        throw rollback;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,

        maxWait: 5000,
        timeout: 60000,
      },
    );
  } catch (error) {
    if (error !== rollback) {
      throw error;
    }
  }

  console.log("PASS: Temporary settings and notification writes rolled back.");

  console.log("Neon: NOT USED");
  console.log("WhatsApp: DISABLED");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
