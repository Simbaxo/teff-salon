import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { registerLoyaltyAppleWalletDevice } from "../../src/lib/loyalty/apple-wallet/device-repository";
import { createLoyaltyAppleWalletSyncAdapter } from "../../src/lib/loyalty/apple-wallet/sync-adapter";
import {
  lockLoyaltyMember,
  lockLoyaltyProgramForOperation,
} from "../../src/lib/loyalty/locks";
import { hashAppleWalletAuthenticationToken } from "../../src/lib/loyalty/wallet-security";
import { scheduleLoyaltyWalletSync } from "../../src/lib/loyalty/wallet-sync-scheduler";
import { runLoyaltyWalletSyncWorker } from "../../src/lib/loyalty/wallet-sync-worker";
import { getSafeTestDatabaseUrl } from "../helpers/test-database";

test("Apple Wallet publishes before sending and preserves a rotated token", async () => {
  const databaseUrl = new URL(getSafeTestDatabaseUrl());
  assert.equal(databaseUrl.hostname, "127.0.0.1");
  assert.equal(databaseUrl.port, "5433");
  assert.equal(databaseUrl.username, "teff_local");
  assert.equal(databaseUrl.pathname, "/teff_rewards_history_test");
  assert.equal(databaseUrl.search, "?sslmode=disable");

  process.env.TEFF_LOYALTY_APPLE_WALLET_ENABLED = "true";
  process.env.TEFF_LOYALTY_GOOGLE_WALLET_ENABLED = "false";
  process.env.TEFF_LOYALTY_WALLET_SYNC_ENABLED = "true";

  const { prisma } = await import("../../src/lib/prisma");
  const inactiveDeviceId = randomUUID();
  const rotatingDeviceId = randomUUID();
  const inactiveToken = randomBytes(32).toString("hex");
  const originalToken = randomBytes(32).toString("hex");
  const replacementToken = randomBytes(32).toString("hex");
  const lateDeviceIdentifier = randomUUID();
  const latePushToken = randomBytes(32).toString("hex");
  const extraDevices = Array.from({ length: 24 }, () => ({
    id: randomUUID(),
    deviceLibraryIdentifier: randomUUID(),
    pushToken: randomBytes(32).toString("hex"),
  }));
  const passToken = randomBytes(32).toString("base64url");
  const passTypeIdentifier = "pass.com.teffbeauty.test";

  process.env.TEFF_LOYALTY_APPLE_PASS_TYPE_IDENTIFIER = passTypeIdentifier;
  process.env.TEFF_LOYALTY_APPLE_TEAM_IDENTIFIER = "TEFFTEST01";

  let fixture:
    | { customerId: number; memberId: number; passId: string }
    | undefined;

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

    // The worker scans the queue globally. Keep this run scoped to its fixture.
    const existingJobs = await prisma.loyaltyWalletSyncJob.count({
      where: {
        OR: [
          { status: "PROCESSING" },
          { status: "PENDING", pass: { provider: "APPLE" } },
        ],
      },
    });
    assert.equal(existingJobs, 0, "The local Wallet queue must be idle.");

    const created = await prisma.$transaction(async (tx) => {
      const customer = await tx.customer.create({
        data: { name: `Apple Wallet Sync Test ${randomUUID()}` },
      });
      const member = await tx.loyaltyMember.create({
        data: { customerId: customer.id },
      });
      const pass = await tx.loyaltyWalletPass.create({
        data: {
          memberId: member.id,
          provider: "APPLE",
          status: "REVOKED",
          revokedAt: new Date(),
          identityFingerprint: randomBytes(32).toString("hex"),
          authenticationTokenHash:
            hashAppleWalletAuthenticationToken(passToken),
        },
      });

      await tx.loyaltyWalletSyncJob.create({
        data: { passId: pass.id, targetRevision: pass.revision },
      });

      await tx.loyaltyWalletAppleDevice.create({
        data: {
          id: inactiveDeviceId,
          deviceLibraryIdentifier: randomUUID(),
          pushToken: inactiveToken,
          registrations: { create: { passId: pass.id } },
        },
      });

      await tx.loyaltyWalletAppleDevice.create({
        data: {
          id: rotatingDeviceId,
          deviceLibraryIdentifier: randomUUID(),
          pushToken: originalToken,
          registrations: { create: { passId: pass.id } },
        },
      });

      return {
        customerId: customer.id,
        memberId: member.id,
        passId: pass.id,
      };
    });

    fixture = created;

    const sentTokens: string[] = [];
    let connectionsClosed = 0;

    const adapter = createLoyaltyAppleWalletSyncAdapter(prisma, () => ({
      async send(token) {
        const pass = await prisma.loyaltyWalletPass.findUniqueOrThrow({
          where: { id: created.passId },
        });

        assert.equal(pass.applePublishedRevision, pass.revision);
        assert.ok(pass.appleUpdateTag);
        sentTokens.push(token);

        if (token === originalToken) {
          // Simulate the device replacing its token while APNs handles the old one.
          await prisma.loyaltyWalletAppleDevice.update({
            where: { id: rotatingDeviceId },
            data: { pushToken: replacementToken },
          });
          return "TOKEN_INACTIVE";
        }

        return token === inactiveToken ? "TOKEN_INACTIVE" : "ACCEPTED";
      },
      close() {
        connectionsClosed++;
      },
    }));

    const firstRun = await runLoyaltyWalletSyncWorker(prisma, {
      APPLE: adapter,
    });
    assert.equal(firstRun.retriesScheduled, 1);
    assert.deepEqual(
      new Set(sentTokens),
      new Set([inactiveToken, originalToken]),
    );

    const firstPass = await prisma.loyaltyWalletPass.findUniqueOrThrow({
      where: { id: created.passId },
    });
    assert.ok(firstPass.appleUpdateTag);
    assert.equal(firstPass.syncedRevision, 0);

    assert.equal(
      await prisma.loyaltyWalletAppleDevice.count({
        where: { id: inactiveDeviceId },
      }),
      0,
    );

    const rotated = await prisma.loyaltyWalletAppleDevice.findUniqueOrThrow({
      where: { id: rotatingDeviceId },
    });
    assert.equal(rotated.pushToken, replacementToken);

    const retry = await prisma.loyaltyWalletSyncJob.findUniqueOrThrow({
      where: { passId: created.passId },
    });
    assert.equal(retry.status, "PENDING");
    assert.ok(retry.nextAttemptAt);
    assert.ok(
      retry.nextAttemptAt.getTime() - firstRun.startedAt.getTime() >=
        15 * 60_000,
    );

    // Make the synthetic retry due without waiting 15 minutes.
    await prisma.loyaltyWalletSyncJob.update({
      where: { id: retry.id },
      data: { nextAttemptAt: new Date(0) },
    });

    const secondRun = await runLoyaltyWalletSyncWorker(prisma, {
      APPLE: adapter,
    });
    assert.equal(secondRun.completed, 1);
    assert.deepEqual(sentTokens.slice(2), [replacementToken]);
    assert.equal(connectionsClosed, 2);

    const finalPass = await prisma.loyaltyWalletPass.findUniqueOrThrow({
      where: { id: created.passId },
    });
    assert.equal(finalPass.appleUpdateTag, firstPass.appleUpdateTag);
    assert.equal(finalPass.syncedRevision, finalPass.revision);

    await prisma.$transaction(async (tx) => {
      await lockLoyaltyProgramForOperation(tx);
      await lockLoyaltyMember(tx, created.memberId);

      await scheduleLoyaltyWalletSync(tx, {
        memberId: created.memberId,
        applePassId: created.passId,
        now: new Date(),
      });
    });

    function registerLateDevice() {
      return prisma.$transaction((tx) =>
        registerLoyaltyAppleWalletDevice(tx, {
          authorization: `ApplePass ${passToken}`,
          passTypeIdentifier,
          serialNumber: created.passId,
          deviceLibraryIdentifier: lateDeviceIdentifier,
          pushToken: latePushToken,
        }),
      );
    }

    let registeredDuringPush = false;
    const inFlightAdapter = createLoyaltyAppleWalletSyncAdapter(prisma, () => ({
      async send(token) {
        if (token === replacementToken && !registeredDuringPush) {
          registeredDuringPush = true;
          assert.equal((await registerLateDevice()).status, "CREATED");
        }

        return "ACCEPTED";
      },
      close() {},
    }));

    const inFlightRun = await runLoyaltyWalletSyncWorker(prisma, {
      APPLE: inFlightAdapter,
    });

    assert.equal(registeredDuringPush, true);
    assert.equal(inFlightRun.newerRevisionPending, 1);

    const queued = await prisma.loyaltyWalletSyncJob.findUniqueOrThrow({
      where: { passId: created.passId },
    });

    assert.equal(queued.status, "PENDING");
    assert.equal(queued.targetRevision, finalPass.revision + 2);
    assert.equal((await registerLateDevice()).status, "ALREADY_REGISTERED");

    const afterDuplicate = await prisma.loyaltyWalletSyncJob.findUniqueOrThrow({
      where: { passId: created.passId },
    });
    assert.equal(afterDuplicate.targetRevision, queued.targetRevision);

    const sendsBeforeRefresh = sentTokens.length;
    const refreshRun = await runLoyaltyWalletSyncWorker(prisma, {
      APPLE: adapter,
    });

    assert.equal(refreshRun.completed, 1);
    assert.ok(sentTokens.slice(sendsBeforeRefresh).includes(latePushToken));

    // Two devices are already registered. Add 24 to cross the page boundary.
    await prisma.$transaction(async (tx) => {
      await lockLoyaltyProgramForOperation(tx);
      await lockLoyaltyMember(tx, created.memberId);

      await tx.loyaltyWalletAppleDevice.createMany({ data: extraDevices });
      await tx.loyaltyWalletAppleRegistration.createMany({
        data: extraDevices.map(({ id }) => ({
          deviceId: id,
          passId: created.passId,
        })),
      });

      await scheduleLoyaltyWalletSync(tx, {
        memberId: created.memberId,
        applePassId: created.passId,
        now: new Date(),
      });
    });

    const sendsBeforePaging = sentTokens.length;
    const firstPage = await runLoyaltyWalletSyncWorker(prisma, {
      APPLE: adapter,
    });

    assert.equal(firstPage.continued, 1);
    assert.equal(sentTokens.length - sendsBeforePaging, 25);

    const checkpoint = await prisma.loyaltyWalletSyncJob.findUniqueOrThrow({
      where: { passId: created.passId },
    });
    assert.equal(checkpoint.status, "PENDING");
    assert.equal(checkpoint.attempts, 0);
    assert.ok(checkpoint.applePushCursor);
    assert.equal(checkpoint.applePushRevision, checkpoint.targetRevision);

    const publishedPass = await prisma.loyaltyWalletPass.findUniqueOrThrow({
      where: { id: created.passId },
    });
    assert.ok(publishedPass.appleUpdateTag);
    assert.ok(publishedPass.syncedRevision < publishedPass.revision);

    const sendsBeforeResume = sentTokens.length;
    const remainingPage = await runLoyaltyWalletSyncWorker(prisma, {
      APPLE: adapter,
    });

    assert.equal(remainingPage.completed, 1);
    assert.equal(sentTokens.length - sendsBeforeResume, 1);
    assert.deepEqual(
      new Set(sentTokens.slice(sendsBeforePaging)),
      new Set([
        replacementToken,
        latePushToken,
        ...extraDevices.map(({ pushToken }) => pushToken),
      ]),
    );

    const completed = await prisma.loyaltyWalletSyncJob.findUniqueOrThrow({
      where: { passId: created.passId },
    });
    assert.equal(completed.status, "COMPLETED");
    assert.equal(completed.applePushCursor, null);
    assert.equal(completed.applePushRevision, null);

    const syncedPass = await prisma.loyaltyWalletPass.findUniqueOrThrow({
      where: { id: created.passId },
    });
    assert.equal(syncedPass.appleUpdateTag, publishedPass.appleUpdateTag);
    assert.equal(syncedPass.syncedRevision, syncedPass.revision);
  } finally {
    try {
      if (fixture) {
        const { customerId, memberId, passId } = fixture;

        await prisma.$transaction([
          prisma.loyaltyWalletAppleDevice.deleteMany({
            where: {
              OR: [
                {
                  id: {
                    in: [
                      inactiveDeviceId,
                      rotatingDeviceId,
                      ...extraDevices.map(({ id }) => id),
                    ],
                  },
                },
                { deviceLibraryIdentifier: lateDeviceIdentifier },
              ],
            },
          }),
          prisma.loyaltyWalletSyncJob.deleteMany({ where: { passId } }),
          prisma.loyaltyWalletPass.deleteMany({ where: { id: passId } }),
          prisma.loyaltyMember.deleteMany({ where: { id: memberId } }),
          prisma.customer.deleteMany({ where: { id: customerId } }),
        ]);
      }
    } finally {
      await prisma.$disconnect();
    }
  }
});
