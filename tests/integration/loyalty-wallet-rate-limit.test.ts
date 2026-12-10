import assert from "node:assert/strict";
import { createHmac, randomBytes, randomInt } from "node:crypto";
import { test } from "node:test";

import { PrismaPg } from "@prisma/adapter-pg";

import {
  Prisma,
  PrismaClient,
  type LoyaltyWalletProvider,
} from "../../src/generated/prisma/client";

import {
  consumeLoyaltyWalletIpRateLimit,
  consumeLoyaltyWalletMemberRateLimit,
} from "../../src/lib/loyalty/wallet-rate-limit";

import { cleanupExpiredLoyaltyWalletRateLimits } from "../../src/lib/loyalty/wallet-rate-limit-cleanup";

import { getSafeTestDatabaseUrl } from "../helpers/test-database";

test("TEFF Rewards Wallet rate limits", async (t) => {
  const connectionString = getSafeTestDatabaseUrl();
  const url = new URL(connectionString);

  // Never execute Wallet tests against Neon.
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.port, "5433");
  assert.equal(url.username, "teff_local");
  assert.equal(url.pathname, "/teff_rewards_history_test");
  assert.equal(url.search, "?sslmode=disable");

  const secret = randomBytes(32).toString("hex");

  const environment = {
    NODE_ENV: "test",
    DATABASE_URL: connectionString,
    TEFF_LOYALTY_AUTH_SECRET: secret,
    TEFF_LOYALTY_APPLE_WALLET_ENABLED: "true",
    TEFF_LOYALTY_GOOGLE_WALLET_ENABLED: "true",
    TEFF_LOYALTY_WALLET_SYNC_ENABLED: "true",
  };

  const originalEnvironment = new Map<string, string | undefined>();

  for (const [key, value] of Object.entries(environment)) {
    originalEnvironment.set(key, process.env[key]);
    process.env[key] = value;
  }

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });

  const options = {
    isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    maxWait: 10000,
    timeout: 30000,
  };

  const testKeys = new Set<string>();

  function counterKey(
    provider: LoyaltyWalletProvider,
    scope: string,
    identity: string,
  ): string {
    const key = createHmac("sha256", secret)
      .update(`teff-wallet-rate-limit:v1:${provider}:${scope}:${identity}`)
      .digest("hex");

    testKeys.add(key);

    return key;
  }

  function memberId(): number {
    return randomInt(1_000_000, 2_000_000_000);
  }

  function ipHash(): string {
    return randomBytes(32).toString("hex");
  }

  function consumeMember(
    id: number,
    provider: LoyaltyWalletProvider = "APPLE",
  ) {
    counterKey(provider, "memberShort", String(id));
    counterKey(provider, "memberDaily", String(id));

    return prisma.$transaction(
      (tx) =>
        consumeLoyaltyWalletMemberRateLimit(tx, {
          provider,
          memberId: id,
        }),
      options,
    );
  }

  function consumeIp(
    identity: string,
    provider: LoyaltyWalletProvider = "APPLE",
  ) {
    counterKey(provider, "ipHourly", identity);

    return prisma.$transaction(
      (tx) =>
        consumeLoyaltyWalletIpRateLimit(tx, {
          provider,
          requestIpHash: identity,
        }),
      options,
    );
  }

  async function expireCounter(key: string, hoursAgo = 1) {
    const expiresAt = new Date(Date.now() - hoursAgo * 3_600_000);

    await prisma.loyaltyWalletRateLimit.update({
      where: { key },
      data: {
        windowStartedAt: new Date(expiresAt.getTime() - 3_600_000),
        expiresAt,
      },
    });
  }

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

    await t.test("member short-window limit", async () => {
      const id = memberId();

      for (let i = 0; i < 5; i++) {
        const result = await consumeMember(id);
        assert.equal(result.allowed, true);
      }

      const rejected = await consumeMember(id);

      assert.equal(rejected.allowed, false);

      if (!rejected.allowed) {
        assert.ok(rejected.retryAfterSeconds > 0);
        assert.ok(rejected.retryAfterSeconds <= 600);
      }
    });

    await t.test("member daily limit", async () => {
      const id = memberId();

      const shortKey = counterKey("APPLE", "memberShort", String(id));

      for (let window = 0; window < 4; window++) {
        for (let i = 0; i < 5; i++) {
          const result = await consumeMember(id);
          assert.equal(result.allowed, true);
        }

        // Simulate the short window expiring while
        // retaining the original daily counter.
        await expireCounter(shortKey);
      }

      const rejected = await consumeMember(id);

      assert.equal(rejected.allowed, false);

      if (!rejected.allowed) {
        assert.ok(rejected.retryAfterSeconds > 600);
        assert.ok(rejected.retryAfterSeconds <= 86_400);
      }

      const daily = await prisma.loyaltyWalletRateLimit.findUniqueOrThrow({
        where: {
          key: counterKey("APPLE", "memberDaily", String(id)),
        },
      });

      assert.equal(daily.count, 20);
    });

    await t.test("IP hourly limit", async () => {
      const ip = ipHash();

      for (let i = 0; i < 30; i++) {
        const result = await consumeIp(ip);
        assert.equal(result.allowed, true);
      }

      const rejected = await consumeIp(ip);

      assert.equal(rejected.allowed, false);

      if (!rejected.allowed) {
        assert.ok(rejected.retryAfterSeconds > 0);
        assert.ok(rejected.retryAfterSeconds <= 3600);
      }
    });

    await t.test(
      "concurrent requests cannot exceed member allowance",
      async () => {
        const id = memberId();

        const results = await Promise.all(
          Array.from({ length: 8 }, () => consumeMember(id)),
        );

        assert.equal(results.filter((result) => result.allowed).length, 5);

        assert.equal(results.filter((result) => !result.allowed).length, 3);

        const short = await prisma.loyaltyWalletRateLimit.findUniqueOrThrow({
          where: {
            key: counterKey("APPLE", "memberShort", String(id)),
          },
        });

        assert.equal(short.count, 5);
      },
    );

    await t.test("expired counter resets", async () => {
      const ip = ipHash();

      assert.equal((await consumeIp(ip)).allowed, true);
      assert.equal((await consumeIp(ip)).allowed, true);

      const key = counterKey("APPLE", "ipHourly", ip);

      await expireCounter(key);

      const renewed = await consumeIp(ip);

      assert.equal(renewed.allowed, true);

      const counter = await prisma.loyaltyWalletRateLimit.findUniqueOrThrow({
        where: { key },
      });

      assert.equal(counter.count, 1);
      assert.ok(counter.expiresAt > new Date());
    });

    await t.test("provider and member isolation", async () => {
      const id = memberId();
      const otherId = memberId();

      for (let i = 0; i < 5; i++) {
        assert.equal((await consumeMember(id)).allowed, true);
      }

      assert.equal((await consumeMember(id)).allowed, false);

      assert.equal((await consumeMember(id, "GOOGLE")).allowed, true);

      assert.equal((await consumeMember(otherId)).allowed, true);
    });

    await t.test("cleanup removes obsolete counters only", async () => {
      const obsoleteIp = ipHash();
      const recentIp = ipHash();
      const activeIp = ipHash();

      await consumeIp(obsoleteIp);
      await consumeIp(recentIp);
      await consumeIp(activeIp);

      const obsoleteKey = counterKey("APPLE", "ipHourly", obsoleteIp);

      const recentKey = counterKey("APPLE", "ipHourly", recentIp);

      const activeKey = counterKey("APPLE", "ipHourly", activeIp);

      await expireCounter(obsoleteKey, 48);
      await expireCounter(recentKey, 1);

      // Roll back maintenance so unrelated local
      // counters are never permanently removed.
      const rollback = new Error("CLEANUP_TEST_ROLLBACK");

      await assert.rejects(
        prisma.$transaction(async (tx) => {
          const result = await cleanupExpiredLoyaltyWalletRateLimits(tx);

          assert.ok(result.deletedCount >= 1);

          assert.equal(
            await tx.loyaltyWalletRateLimit.findUnique({
              where: { key: obsoleteKey },
            }),
            null,
          );

          assert.ok(
            await tx.loyaltyWalletRateLimit.findUnique({
              where: { key: recentKey },
            }),
          );

          assert.ok(
            await tx.loyaltyWalletRateLimit.findUnique({
              where: { key: activeKey },
            }),
          );

          throw rollback;
        }, options),
        (error: unknown) => error === rollback,
      );
    });

    await t.test("cleanup skips a locked counter during renewal", async () => {
      const ip = ipHash();

      await consumeIp(ip);

      const key = counterKey("APPLE", "ipHourly", ip);

      await expireCounter(key, 48);

      let signalRenewal!: () => void;
      let releaseRenewal!: () => void;

      const renewalReady = new Promise<void>((resolve) => {
        signalRenewal = resolve;
      });

      const renewalReleased = new Promise<void>((resolve) => {
        releaseRenewal = resolve;
      });

      const renewal = prisma.$transaction(async (tx) => {
        const result = await consumeLoyaltyWalletIpRateLimit(tx, {
          provider: "APPLE",
          requestIpHash: ip,
        });

        assert.equal(result.allowed, true);

        signalRenewal();

        // Hold the renewed counter's row lock.
        await renewalReleased;
      }, options);

      try {
        await Promise.race([
          renewalReady,
          renewal.then(() => {
            throw new Error("RENEWAL_FINISHED_TOO_EARLY");
          }),
        ]);

        const rollback = new Error("CONCURRENT_CLEANUP_ROLLBACK");

        await assert.rejects(
          prisma.$transaction(async (tx) => {
            await cleanupExpiredLoyaltyWalletRateLimits(tx);

            const existing = await tx.loyaltyWalletRateLimit.findUnique({
              where: { key },
            });

            assert.ok(existing);

            throw rollback;
          }, options),
          (error: unknown) => error === rollback,
        );
      } finally {
        releaseRenewal();
        await renewal;
      }

      const renewed = await prisma.loyaltyWalletRateLimit.findUniqueOrThrow({
        where: { key },
      });

      assert.equal(renewed.count, 1);
      assert.ok(renewed.expiresAt > new Date());
    });

    await t.test("disabled synchronization skips cleanup", async () => {
      process.env.TEFF_LOYALTY_WALLET_SYNC_ENABLED = "false";

      try {
        const result = await prisma.$transaction(
          (tx) => cleanupExpiredLoyaltyWalletRateLimits(tx),
          options,
        );

        assert.equal(result.deletedCount, 0);
      } finally {
        process.env.TEFF_LOYALTY_WALLET_SYNC_ENABLED = "true";
      }
    });
  } finally {
    try {
      // Delete only counters generated by this test run.
      await prisma.loyaltyWalletRateLimit.deleteMany({
        where: {
          key: { in: [...testKeys] },
        },
      });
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
  }
});
