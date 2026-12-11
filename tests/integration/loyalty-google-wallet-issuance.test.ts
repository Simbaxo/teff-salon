import assert from "node:assert/strict";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  generateLoyaltySessionToken,
  hashLoyaltySessionToken,
} from "../../src/lib/loyalty/auth-security";
import { buildLoyaltyGoogleWalletObjectId } from "../../src/lib/loyalty/google-wallet/config";
import { prepareLoyaltyGoogleWalletIssuance } from "../../src/lib/loyalty/google-wallet/issuance";
import { lockLoyaltyProgramForUpdate } from "../../src/lib/loyalty/locks";
import { hashLoyaltyWalletContent } from "../../src/lib/loyalty/wallet-content";
import { loadLoyaltyWalletSyncData } from "../../src/lib/loyalty/wallet-sync-data";
import { recordLoyaltyWalletSyncOutcome } from "../../src/lib/loyalty/wallet-sync-outcome";
import { claimLoyaltyWalletSyncJob } from "../../src/lib/loyalty/wallet-sync-queue";
import { getSafeTestDatabaseUrl } from "../helpers/test-database";

test("Google Wallet reuses a pending job and returns ready after confirmed sync", async () => {
  const url = new URL(getSafeTestDatabaseUrl());
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.port, "5433");
  assert.equal(url.username, "teff_local");
  assert.equal(url.pathname, "/teff_rewards_history_test");
  assert.equal(url.search, "?sslmode=disable");

  process.env.TEFF_LOYALTY_AUTH_ENABLED = "true";
  process.env.TEFF_LOYALTY_GOOGLE_WALLET_ENABLED = "true";
  process.env.TEFF_LOYALTY_WALLET_SYNC_ENABLED = "true";
  process.env.TEFF_LOYALTY_WALLET_IDENTITY_SECRET =
    randomBytes(32).toString("hex");

  const { prisma } = await import("../../src/lib/prisma");
  const rollback = new Error("ROLL_BACK_GOOGLE_WALLET_ISSUANCE_FIXTURE");
  const now = new Date();
  const config = { issuerId: "123456789", classId: "123456789.teff_rewards" };
  const token = generateLoyaltySessionToken();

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
        await lockLoyaltyProgramForUpdate(tx);
        await tx.loyaltyProgram.update({
          where: { id: 1 },
          data: { status: "ACTIVE", launchedAt: now, pausedAt: null },
        });

        const phone = `+57300${randomInt(10_000_000).toString().padStart(7, "0")}`;
        const customer = await tx.customer.create({
          data: { name: `Wallet Test ${randomUUID()}`, phone },
        });
        const member = await tx.loyaltyMember.create({
          data: {
            customerId: customer.id,
            verifiedPhone: phone,
            phoneVerifiedAt: now,
            enrolledAt: now,
            termsAcceptedAt: now,
            termsVersion: "wallet-test",
            privacyPolicyAcceptedAt: now,
            privacyPolicyVersion: "wallet-test",
          },
        });
        const session = await tx.loyaltySession.create({
          data: {
            memberId: member.id,
            verifiedPhone: phone,
            tokenHash: hashLoyaltySessionToken(token),
            expiresAt: new Date(now.getTime() + 60_000),
          },
        });

        const input = { config, token, now };
        assert.deepEqual(await prepareLoyaltyGoogleWalletIssuance(tx, input), {
          status: "PENDING",
        });

        const pass = await tx.loyaltyWalletPass.findFirstOrThrow({
          where: { memberId: member.id, provider: "GOOGLE" },
          include: { syncJob: true },
        });
        assert.ok(pass.syncJob);

        const retryAt = new Date(now.getTime() + 5 * 60_000);
        await tx.loyaltyWalletSyncJob.update({
          where: { id: pass.syncJob.id },
          data: { attempts: 1, nextAttemptAt: retryAt },
        });

        assert.deepEqual(await prepareLoyaltyGoogleWalletIssuance(tx, input), {
          status: "PENDING",
        });

        const unchanged = await tx.loyaltyWalletSyncJob.findUniqueOrThrow({
          where: { passId: pass.id },
        });
        assert.equal(unchanged.id, pass.syncJob.id);
        assert.equal(unchanged.attempts, 1);
        assert.deepEqual(unchanged.nextAttemptAt, retryAt);

        await tx.loyaltyWalletSyncJob.update({
          where: { id: unchanged.id },
          data: { nextAttemptAt: now },
        });

        const claim = await claimLoyaltyWalletSyncJob(tx, {
          jobId: unchanged.id,
          now,
        });
        assert.ok(claim?.job.lockToken);

        const data = await loadLoyaltyWalletSyncData(tx, {
          passId: pass.id,
          now,
        });
        assert.equal(data?.status, "AVAILABLE");
        assert.ok(data);

        // Model a successful provider write without contacting Google.
        await tx.loyaltyWalletPass.update({
          where: { id: pass.id },
          data: {
            externalId: buildLoyaltyGoogleWalletObjectId(config, pass.id),
          },
        });

        const outcome = await recordLoyaltyWalletSyncOutcome(tx, {
          jobId: claim.job.id,
          lockToken: claim.job.lockToken,
          claimedRevision: claim.claimedRevision,
          contentHash: hashLoyaltyWalletContent(data),
          result: { success: true },
          now,
        });
        assert.equal(outcome.status, "COMPLETED");

        assert.deepEqual(await prepareLoyaltyGoogleWalletIssuance(tx, input), {
          status: "READY",
          passId: pass.id,
        });

        await tx.loyaltySession.update({
          where: { id: session.id },
          data: { revokedAt: now },
        });
        assert.deepEqual(await prepareLoyaltyGoogleWalletIssuance(tx, input), {
          status: "UNAVAILABLE",
        });

        throw rollback;
      }),
      (error: unknown) => error === rollback,
    );
  } finally {
    await prisma.$disconnect();
  }
});
