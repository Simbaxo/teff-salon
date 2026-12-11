import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { createLoyaltyGoogleWalletSyncAdapter } from "../../src/lib/loyalty/google-wallet/sync-adapter";
import { runLoyaltyWalletSyncWorker } from "../../src/lib/loyalty/wallet-sync-worker";
import { getSafeTestDatabaseUrl } from "../helpers/test-database";

test("Google Wallet sync redacts revoked passes and preserves uncertain writes", async (t) => {
  const databaseUrl = new URL(getSafeTestDatabaseUrl());
  assert.equal(databaseUrl.hostname, "127.0.0.1");
  assert.equal(databaseUrl.port, "5433");
  assert.equal(databaseUrl.username, "teff_local");
  assert.equal(databaseUrl.pathname, "/teff_rewards_history_test");
  assert.equal(databaseUrl.search, "?sslmode=disable");

  const issuerId = "123456789";
  const classId = `${issuerId}.teff_rewards`;
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });

  process.env.TEFF_LOYALTY_APPLE_WALLET_ENABLED = "false";
  process.env.TEFF_LOYALTY_GOOGLE_WALLET_ENABLED = "true";
  process.env.TEFF_LOYALTY_WALLET_SYNC_ENABLED = "true";
  process.env.TEFF_LOYALTY_GOOGLE_WALLET_ISSUER_ID = issuerId;
  process.env.TEFF_LOYALTY_GOOGLE_WALLET_SERVICE_ACCOUNT_BASE64 = Buffer.from(
    JSON.stringify({
      type: "service_account",
      client_email: "teff-test@test-project.iam.gserviceaccount.com",
      private_key_id: "test-key",
      private_key: privateKey.export({ format: "pem", type: "pkcs8" }),
    }),
  ).toString("base64");

  const { prisma } = await import("../../src/lib/prisma");
  let fixture:
    | { customerId: number; memberId: number; passIds: string[] }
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

    assert.equal(
      await prisma.loyaltyWalletSyncJob.count({
        where: {
          OR: [
            { status: "PROCESSING" },
            { status: "PENDING", pass: { provider: "GOOGLE" } },
          ],
        },
      }),
      0,
      "The local Wallet queue must be idle.",
    );

    const created = await prisma.$transaction(async (tx) => {
      const customer = await tx.customer.create({
        data: { name: `Google Wallet Test ${randomUUID()}` },
      });
      const member = await tx.loyaltyMember.create({
        data: { customerId: customer.id },
      });
      const passIds: string[] = [];

      for (const generation of [1, 2]) {
        const pass = await tx.loyaltyWalletPass.create({
          data: {
            memberId: member.id,
            provider: "GOOGLE",
            status: "REVOKED",
            revokedAt: new Date(),
            generation,
            identityFingerprint: randomBytes(32).toString("hex"),
          },
        });

        await tx.loyaltyWalletSyncJob.create({
          data: { passId: pass.id, targetRevision: pass.revision },
        });
        passIds.push(pass.id);
      }

      return { customerId: customer.id, memberId: member.id, passIds };
    });

    fixture = created;

    const [redactedId, uncertainId] = created.passIds.map(
      (passId) => `${issuerId}.teff_rewards_${passId}`,
    );
    const writes: string[] = [];

    t.mock.method(
      globalThis,
      "fetch",
      async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
        assert.ok(typeof input === "string");

        if (input === "https://oauth2.googleapis.com/token") {
          assert.equal(init?.method, "POST");
          return Response.json({
            access_token: "synthetic-access-token",
            token_type: "Bearer",
          });
        }

        const url = new URL(input);
        assert.equal(url.origin, "https://walletobjects.googleapis.com");
        const id = decodeURIComponent(url.pathname.split("/").at(-1) ?? "");
        assert.ok(id === redactedId || id === uncertainId);

        if (init?.method === "GET") {
          return Response.json({ id, classId, state: "ACTIVE" });
        }

        assert.equal(init?.method, "PUT");
        assert.ok(typeof init?.body === "string");
        const payload = JSON.parse(init.body);

        assert.equal(payload.id, id);
        assert.equal(payload.classId, classId);
        assert.equal(payload.state, "INACTIVE");
        for (const field of [
          "accountName",
          "loyaltyPoints",
          "secondaryLoyaltyPoints",
          "barcode",
        ]) {
          assert.equal(Object.hasOwn(payload, field), false);
        }

        writes.push(id);

        return id === uncertainId
          ? new Response(null, { status: 503 })
          : Response.json({ id, classId, state: "INACTIVE" });
      },
    );

    const adapters = { GOOGLE: createLoyaltyGoogleWalletSyncAdapter(prisma) };
    const result = await runLoyaltyWalletSyncWorker(prisma, adapters);
    assert.equal(result.completed, 1);
    assert.equal(result.failed, 1);
    assert.equal(result.retriesScheduled, 0);
    assert.deepEqual(new Set(writes), new Set([redactedId, uncertainId]));

    const failed = await prisma.loyaltyWalletSyncJob.findUniqueOrThrow({
      where: { passId: created.passIds[1] },
      include: { pass: true },
    });
    assert.equal(failed.status, "FAILED");
    assert.equal(failed.lastError, "PROVIDER_OUTCOME_UNCERTAIN");
    assert.equal(failed.nextAttemptAt, null);
    assert.equal(failed.pass.externalId, uncertainId);

    const repeated = await runLoyaltyWalletSyncWorker(prisma, adapters);
    assert.equal(repeated.claimed, 0);
    assert.equal(writes.length, 2);
  } finally {
    try {
      if (fixture) {
        const { customerId, memberId, passIds } = fixture;
        await prisma.$transaction([
          prisma.loyaltyWalletPass.deleteMany({
            where: { id: { in: passIds } },
          }),
          prisma.loyaltyMember.deleteMany({ where: { id: memberId } }),
          prisma.customer.deleteMany({ where: { id: customerId } }),
        ]);
      }
    } finally {
      await prisma.$disconnect();
    }
  }
});
