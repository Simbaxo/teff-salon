import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import { test } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client";
import { createLoyaltyWalletIdentityFingerprint } from "../../src/lib/loyalty/wallet-identity";
import {
  lockLoyaltyProgramForUpdate,
  lockLoyaltyMember,
} from "../../src/lib/loyalty/locks";
import { loadLoyaltyWalletSyncData } from "../../src/lib/loyalty/wallet-sync-data";
import { hashLoyaltyWalletContent } from "../../src/lib/loyalty/wallet-content";
import { reconcileLoyaltyWalletPass } from "../../src/lib/loyalty/wallet-reconciliation";
import { claimLoyaltyWalletSyncJob } from "../../src/lib/loyalty/wallet-sync-queue";
import { recordLoyaltyWalletSyncOutcome } from "../../src/lib/loyalty/wallet-sync-outcome";
import { getSafeTestDatabaseUrl } from "../helpers/test-database";

test("TEFF Rewards Wallet transactional integrity", async (t) => {
  const connectionString = getSafeTestDatabaseUrl();
  const url = new URL(connectionString);

  // Wallet integration tests are strictly local.
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.port, "5433");
  assert.equal(url.username, "teff_local");
  assert.equal(url.pathname, "/teff_rewards_history_test");
  assert.equal(url.search, "?sslmode=disable");

  const testEnvironment = {
    NODE_ENV: "test",
    DATABASE_URL: connectionString,

    TEFF_LOYALTY_APPLE_WALLET_ENABLED: "false",
    TEFF_LOYALTY_GOOGLE_WALLET_ENABLED: "true",
    TEFF_LOYALTY_WALLET_SYNC_ENABLED: "true",

    TEFF_LOYALTY_WALLET_IDENTITY_SECRET: "33".repeat(32),
    TEFF_LOYALTY_APPLE_WALLET_TOKEN_SECRET: "44".repeat(32),
  };

  const originalEnvironment = new Map<string, string | undefined>();

  for (const [key, value] of Object.entries(testEnvironment)) {
    originalEnvironment.set(key, process.env[key]);
    process.env[key] = value;
  }

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });

  const rollback = new Error("WALLET_TEST_ROLLBACK");

  const now = new Date();

  const future = new Date(now.getTime() + 2 * 60 * 60_000);

  try {
    const identity = await prisma.$queryRaw<
      { database: string; username: string }[]
    >`
      SELECT
        current_database() AS database,
        current_user AS username
    `;

    assert.equal(identity[0]?.database, "teff_rewards_history_test");

    assert.equal(identity[0]?.username, "teff_local");

    await assert.rejects(
      prisma.$transaction(
        async (tx) => {
          // Isolate temporary program changes from other operations.
          await lockLoyaltyProgramForUpdate(tx);

          // Establish a deterministic DRAFT fixture.
          // The surrounding transaction always rolls back.
          const program = await tx.loyaltyProgram.update({
            where: { id: 1 },
            data: {
              status: "DRAFT",
              launchedAt: null,
              pausedAt: null,
            },
          });

          assert.equal(program.status, "DRAFT");
          assert.equal(program.launchedAt, null);
          assert.equal(program.pausedAt, null);

          // Generate unused synthetic identities for each test run.
          // Never modify or delete existing customer records.
          const reservedPhones = new Set<string>();

          async function generateUnusedTestPhone(): Promise<string> {
            for (let attempt = 0; attempt < 100; attempt++) {
              const phone = `+57300${randomInt(0, 10_000_000)
                .toString()
                .padStart(7, "0")}`;

              if (reservedPhones.has(phone)) {
                continue;
              }

              const customer = await tx.customer.findUnique({
                where: { phone },
                select: { id: true },
              });

              const member = await tx.loyaltyMember.findUnique({
                where: { verifiedPhone: phone },
                select: { id: true },
              });

              if (!customer && !member) {
                reservedPhones.add(phone);
                return phone;
              }
            }

            throw new Error("WALLET_TEST_PHONE_UNAVAILABLE");
          }

          const verifiedPhone = await generateUnusedTestPhone();
          const replacementPhone = await generateUnusedTestPhone();

          const customer = await tx.customer.create({
            data: {
              name: `Wallet Test ${randomUUID()}`,
              phone: verifiedPhone,
            },
          });

          const member = await tx.loyaltyMember.create({
            data: {
              customerId: customer.id,

              verifiedPhone,
              phoneVerifiedAt: now,

              enrolledAt: now,

              termsAcceptedAt: now,
              termsVersion: "wallet-test",

              privacyPolicyAcceptedAt: now,
              privacyPolicyVersion: "wallet-test",
            },
          });

          await lockLoyaltyMember(tx, member.id);

          const fingerprint = createLoyaltyWalletIdentityFingerprint({
            memberId: member.id,
            customerId: customer.id,
            verifiedPhone,
          });

          const pass = await tx.loyaltyWalletPass.create({
            data: {
              memberId: member.id,
              provider: "GOOGLE",
              generation: 1,
              identityFingerprint: fingerprint,
              nextReconcileAt: now,
            },
          });

          const input = {
            passId: pass.id,
            now,
          };

          await t.test(
            "new pass reconciliation schedules synchronization",
            async () => {
              const outcome = await reconcileLoyaltyWalletPass(tx, input);

              assert.equal(outcome.status, "SCHEDULED");

              const current = await tx.loyaltyWalletPass.findUniqueOrThrow({
                where: { id: pass.id },
                include: { syncJob: true },
              });

              assert.equal(current.revision, 2);
              assert.equal(current.syncJob?.status, "PENDING");
              assert.equal(current.syncJob?.targetRevision, 2);
            },
          );

          await t.test(
            "successful synchronization persists content and revision",
            async () => {
              const job = await tx.loyaltyWalletSyncJob.findUniqueOrThrow({
                where: { passId: pass.id },
              });

              const claim = await claimLoyaltyWalletSyncJob(tx, {
                jobId: job.id,
                now,
              });

              assert.ok(claim);
              assert.ok(claim.job.lockToken);

              const data = await loadLoyaltyWalletSyncData(tx, input);

              assert.ok(data);

              // DRAFT programs must not expose customer benefits.
              assert.equal(data.status, "UNAVAILABLE");

              const contentHash = hashLoyaltyWalletContent(data);

              const outcome = await recordLoyaltyWalletSyncOutcome(tx, {
                jobId: job.id,
                lockToken: claim.job.lockToken,
                claimedRevision: claim.claimedRevision,
                contentHash,
                result: { success: true },
                now,
              });

              assert.equal(outcome.status, "COMPLETED");

              const current = await tx.loyaltyWalletPass.findUniqueOrThrow({
                where: { id: pass.id },
              });

              assert.equal(current.syncedRevision, 2);
              assert.equal(current.syncedContentHash, contentHash);
            },
          );

          await t.test(
            "unchanged content does not generate another revision",
            async () => {
              const outcome = await reconcileLoyaltyWalletPass(tx, {
                passId: pass.id,
                now: future,
              });

              assert.equal(outcome.status, "UNCHANGED");

              const current = await tx.loyaltyWalletPass.findUniqueOrThrow({
                where: { id: pass.id },
                include: { syncJob: true },
              });

              assert.equal(current.revision, 2);
              assert.equal(current.syncJob?.status, "COMPLETED");
            },
          );

          await t.test(
            "membership suspension schedules a redacted pass update",
            async () => {
              await tx.loyaltyMember.update({
                where: { id: member.id },
                data: {
                  status: "SUSPENDED",
                  suspendedAt: future,
                  suspensionReason: "Wallet integration test",
                },
              });

              const data = await loadLoyaltyWalletSyncData(tx, {
                passId: pass.id,
                now: future,
              });

              assert.ok(data);
              assert.equal(data.status, "UNAVAILABLE");
              assert.equal(data.pass.status, "SUSPENDED");
              assert.equal(data.pass.revision, 3);
              assert.equal("customer" in data, false);
              assert.equal("balance" in data, false);

              const job = await tx.loyaltyWalletSyncJob.findUniqueOrThrow({
                where: { passId: pass.id },
              });

              assert.equal(job.status, "PENDING");
              assert.equal(job.targetRevision, 3);
            },
          );

          await t.test(
            "matching identity permits reinstatement without replacing the pass",
            async () => {
              await tx.loyaltyMember.update({
                where: { id: member.id },
                data: {
                  status: "ACTIVE",
                  suspendedAt: null,
                  suspensionReason: null,
                },
              });

              const data = await loadLoyaltyWalletSyncData(tx, {
                passId: pass.id,
                now: future,
              });

              assert.ok(data);
              assert.equal(data.pass.id, pass.id);
              assert.equal(data.pass.status, "ACTIVE");
              assert.equal(data.pass.revision, 4);

              // Program remains DRAFT.
              assert.equal(data.status, "UNAVAILABLE");
            },
          );

          await t.test(
            "older synchronization completion preserves a newer revision",
            async () => {
              const job = await tx.loyaltyWalletSyncJob.findUniqueOrThrow({
                where: { passId: pass.id },
              });

              const claim = await claimLoyaltyWalletSyncJob(tx, {
                jobId: job.id,
                now: future,
              });

              assert.ok(claim);
              assert.ok(claim.job.lockToken);
              assert.equal(claim.claimedRevision, 4);

              const previousData = await loadLoyaltyWalletSyncData(tx, {
                passId: pass.id,
                now: future,
              });

              assert.ok(previousData);

              const previousHash = hashLoyaltyWalletContent(previousData);

              await tx.loyaltyMember.update({
                where: { id: member.id },
                data: {
                  status: "SUSPENDED",
                  suspendedAt: future,
                  suspensionReason: "Wallet revision test",
                },
              });

              const currentData = await loadLoyaltyWalletSyncData(tx, {
                passId: pass.id,
                now: future,
              });

              assert.ok(currentData);
              assert.equal(currentData.pass.revision, 5);

              const outcome = await recordLoyaltyWalletSyncOutcome(tx, {
                jobId: job.id,
                lockToken: claim.job.lockToken,
                claimedRevision: claim.claimedRevision,
                contentHash: previousHash,
                result: { success: true },
                now: future,
              });

              assert.equal(outcome.status, "NEWER_REVISION_PENDING");

              const current = await tx.loyaltyWalletPass.findUniqueOrThrow({
                where: { id: pass.id },
                include: { syncJob: true },
              });

              assert.equal(current.revision, 5);
              assert.equal(current.syncedRevision, 4);
              assert.equal(current.syncedContentHash, previousHash);
              assert.equal(current.syncJob?.status, "PENDING");
              assert.equal(current.syncJob?.targetRevision, 5);
            },
          );

          await t.test(
            "uncertain synchronization failures are not automatically retried",
            async () => {
              const job = await tx.loyaltyWalletSyncJob.findUniqueOrThrow({
                where: { passId: pass.id },
              });

              const claim = await claimLoyaltyWalletSyncJob(tx, {
                jobId: job.id,
                now: future,
              });

              assert.ok(claim);
              assert.ok(claim.job.lockToken);

              const outcome = await recordLoyaltyWalletSyncOutcome(tx, {
                jobId: job.id,
                lockToken: claim.job.lockToken,
                claimedRevision: claim.claimedRevision,
                contentHash: null,
                result: {
                  success: false,
                  reason: "PROVIDER_OUTCOME_UNCERTAIN",
                  retryable: false,
                },
                now: future,
              });

              assert.equal(outcome.status, "FAILED");

              const reconciliation = await reconcileLoyaltyWalletPass(tx, {
                passId: pass.id,
                now: future,
              });

              assert.equal(reconciliation.status, "RECOVERY_REQUIRED");

              const current = await tx.loyaltyWalletSyncJob.findUniqueOrThrow({
                where: { passId: pass.id },
              });

              assert.equal(current.status, "FAILED");
              assert.equal(current.lastError, "PROVIDER_OUTCOME_UNCERTAIN");
              assert.equal(current.nextAttemptAt, null);
            },
          );

          await t.test(
            "identity changes permanently revoke the previous pass",
            async () => {
              await tx.customer.update({
                where: { id: customer.id },
                data: {
                  phone: replacementPhone,
                },
              });

              await tx.loyaltyMember.update({
                where: { id: member.id },
                data: {
                  verifiedPhone: replacementPhone,
                  phoneVerifiedAt: future,

                  status: "ACTIVE",
                  suspendedAt: null,
                  suspensionReason: null,
                },
              });

              const data = await loadLoyaltyWalletSyncData(tx, {
                passId: pass.id,
                now: future,
              });

              assert.ok(data);
              assert.equal(data.status, "UNAVAILABLE");
              assert.equal(data.pass.status, "REVOKED");
              assert.equal(data.pass.revision, 6);
              assert.equal("customer" in data, false);
              assert.equal("balance" in data, false);

              const current = await tx.loyaltyWalletPass.findUniqueOrThrow({
                where: { id: pass.id },
                include: { syncJob: true },
              });

              assert.ok(current.revokedAt);

              // Preserve uncertain external outcomes.
              assert.equal(current.syncJob?.status, "FAILED");
              assert.equal(current.syncJob?.targetRevision, 6);
            },
          );

          await t.test(
            "historical revoked passes permit a new identity-bound generation",
            async () => {
              const replacementFingerprint =
                createLoyaltyWalletIdentityFingerprint({
                  memberId: member.id,
                  customerId: customer.id,
                  verifiedPhone: replacementPhone,
                });

              const replacement = await tx.loyaltyWalletPass.create({
                data: {
                  memberId: member.id,
                  provider: "GOOGLE",

                  generation: 2,

                  identityFingerprint: replacementFingerprint,

                  nextReconcileAt: future,
                },
              });

              assert.notEqual(replacement.id, pass.id);
              assert.notEqual(replacement.identityFingerprint, fingerprint);

              const original = await tx.loyaltyWalletPass.findUniqueOrThrow({
                where: { id: pass.id },
              });

              assert.equal(original.status, "REVOKED");
              assert.equal(replacement.status, "ACTIVE");

              const currentPassCount = await tx.loyaltyWalletPass.count({
                where: {
                  memberId: member.id,
                  provider: "GOOGLE",
                  status: {
                    in: ["ACTIVE", "SUSPENDED"],
                  },
                },
              });

              assert.equal(currentPassCount, 1);
            },
          );

          // Always discard synthetic test records.
          throw rollback;
        },
        {
          maxWait: 5000,
          timeout: 60_000,
        },
      ),
      (error: unknown) => error === rollback,
    );
  } finally {
    await prisma.$disconnect();

    for (const [key, value] of originalEnvironment) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
});
