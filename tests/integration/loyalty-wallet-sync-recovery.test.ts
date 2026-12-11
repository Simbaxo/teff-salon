import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { LOYALTY_WALLET_LIMITS } from "../../src/lib/loyalty/wallet-config";
import { recoverStuckLoyaltyWalletSyncJobs } from "../../src/lib/loyalty/wallet-sync-recovery";
import { getSafeTestDatabaseUrl } from "../helpers/test-database";

test("Wallet recovery requeues only Apple claims with attempts remaining", async () => {
  const url = new URL(getSafeTestDatabaseUrl());
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.port, "5433");
  assert.equal(url.username, "teff_local");
  assert.equal(url.pathname, "/teff_rewards_history_test");
  assert.equal(url.search, "?sslmode=disable");

  process.env.TEFF_LOYALTY_APPLE_WALLET_ENABLED = "true";
  process.env.TEFF_LOYALTY_GOOGLE_WALLET_ENABLED = "true";
  process.env.TEFF_LOYALTY_WALLET_SYNC_ENABLED = "true";

  const { prisma } = await import("../../src/lib/prisma");
  const rollback = new Error("ROLL_BACK_WALLET_RECOVERY_FIXTURES");
  const now = new Date();
  const lockedAt = new Date(
    now.getTime() - (LOYALTY_WALLET_LIMITS.lockTimeoutMinutes + 1) * 60_000,
  );

  try {
    const [database] = await prisma.$queryRaw<
      { name: string; username: string }[]
    >`
      SELECT current_database() AS name, current_user AS username
    `;
    assert.deepEqual(database, {
      name: "teff_rewards_history_test",
      username: "teff_local",
    });

    await assert.rejects(
      prisma.$transaction(async (tx) => {
        assert.equal(
          await tx.loyaltyWalletSyncJob.count({
            where: { status: "PROCESSING" },
          }),
          0,
          "The local Wallet queue must have no processing jobs.",
        );

        const customer = await tx.customer.create({
          data: { name: `Wallet Recovery Test ${randomUUID()}` },
        });
        const member = await tx.loyaltyMember.create({
          data: { customerId: customer.id },
        });

        const scenarios = [
          {
            provider: "APPLE",
            generation: 1,
            attempts: 1,
            expected: "PENDING",
          },
          {
            provider: "APPLE",
            generation: 2,
            attempts: LOYALTY_WALLET_LIMITS.maxAttempts,
            expected: "FAILED",
          },
          {
            provider: "GOOGLE",
            generation: 1,
            attempts: 1,
            expected: "FAILED",
          },
        ] as const;

        const fixtures = [];

        for (const scenario of scenarios) {
          const pass = await tx.loyaltyWalletPass.create({
            data: {
              memberId: member.id,
              provider: scenario.provider,
              generation: scenario.generation,
              status: "REVOKED",
              revokedAt: now,
              identityFingerprint: randomBytes(32).toString("hex"),
            },
          });

          const job = await tx.loyaltyWalletSyncJob.create({
            data: {
              passId: pass.id,
              targetRevision: pass.revision,
              status: "PROCESSING",
              attempts: scenario.attempts,
              lockedAt,
              lockToken: randomUUID(),
            },
          });

          fixtures.push({ jobId: job.id, scenario });
        }

        const result = await recoverStuckLoyaltyWalletSyncJobs(tx, now);
        assert.equal(result.recoveredCount, fixtures.length);

        for (const { jobId, scenario } of fixtures) {
          const job = await tx.loyaltyWalletSyncJob.findUniqueOrThrow({
            where: { id: jobId },
          });

          assert.equal(job.status, scenario.expected);
          assert.equal(job.attempts, scenario.attempts);
          assert.equal(job.lockedAt, null);
          assert.equal(job.lockToken, null);
          assert.equal(job.lastError, "PROCESSING_TIMEOUT");
          assert.deepEqual(
            job.nextAttemptAt,
            scenario.expected === "PENDING" ? now : null,
          );
        }

        throw rollback;
      }),
      (error: unknown) => error === rollback,
    );
  } finally {
    await prisma.$disconnect();
  }
});
