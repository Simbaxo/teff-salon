import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";

import { PrismaClient, Prisma } from "../../../src/generated/prisma/client";

import { PrismaPg } from "@prisma/adapter-pg";

import { createLoyaltyVerification } from "../../../src/lib/loyalty/verification-service";
import { getLoyaltyRequestIpHash } from "../../../src/lib/loyalty/request-identity";
import { LOYALTY_AUTH_LIMITS } from "../../../src/lib/loyalty/constants";

// Strict local database protection.
assert.equal(process.env.NODE_ENV, "test");

const connectionString = process.env.DATABASE_URL;
assert.ok(connectionString);

const url = new URL(connectionString);

assert.equal(url.protocol, "postgresql:");
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.port, "5433");
assert.equal(url.pathname, "/teff_rewards_history_test");
assert.equal(url.username, "teff_local");
assert.equal(url.search, "?sslmode=disable");

// Never use live messaging credentials.
process.env.TEFF_LOYALTY_AUTH_SECRET = randomBytes(32).toString("hex");

process.env.TEFF_LOYALTY_DELIVERY_MODE = "disabled";

delete process.env.WAIA_API_KEY;

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});

const transactionOptions = {
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
  maxWait: 5000,
  timeout: 15000,
};

const fixtureIds: string[] = [];
const now = new Date();

const ipHash = randomBytes(32).toString("hex");
const otherIpHash = randomBytes(32).toString("hex");

let phoneIndex = 0;

function nextPhone() {
  phoneIndex++;
  return `+1202556${String(phoneIndex).padStart(4, "0")}`;
}

// Insert expired synthetic challenges without sending messages.
async function seedChallenges(count: number, requestIpHash: string) {
  const rows = Array.from({ length: count }, () => {
    const id = randomUUID();
    fixtureIds.push(id);

    return {
      id,
      phone: nextPhone(),
      requestIpHash,
      codeHash: randomBytes(32).toString("hex"),
      status: "EXPIRED" as const,
      attempts: 0,
      maxAttempts: LOYALTY_AUTH_LIMITS.maximumVerificationAttempts,
      createdAt: new Date(now.getTime() - 600_000),
      expiresAt: new Date(now.getTime() - 300_000),
    };
  });

  await prisma.loyaltyVerification.createMany({
    data: rows,
  });
}

async function requestCode(requestIpHash: string) {
  const phone = nextPhone();

  const result = await prisma.$transaction(
    (tx) =>
      createLoyaltyVerification(tx, {
        phone,
        requestIpHash,
        now: new Date(),
      }),
    transactionOptions,
  );

  if (result.success) {
    fixtureIds.push(result.data.challengeId);
  }

  return result;
}

async function main() {
  const database = await prisma.$queryRaw<
    { name: string }[]
  >`SELECT current_database() AS name`;

  assert.equal(database[0]?.name, "teff_rewards_history_test");

  // Avoid collisions with existing verification records.
  const existing = await prisma.loyaltyVerification.count({
    where: {
      phone: {
        startsWith: "+1202556",
      },
    },
  });

  if (existing > 0) {
    throw new Error("Test phone range already in use.");
  }

  // 1. Verify secure IP hashing.
  const request = new Request("http://localhost:3103/api/loyalty/auth");

  const hash = getLoyaltyRequestIpHash(request);

  assert.match(hash, /^[a-f0-9]{64}$/);
  assert.equal(hash, getLoyaltyRequestIpHash(request));

  console.log("PASS 1: Secure IP hashing.");

  const recentCount = await prisma.loyaltyVerification.count({
    where: {
      createdAt: {
        gt: new Date(now.getTime() - 86_400_000),
      },
    },
  });

  assert.ok(
    recentCount < LOYALTY_AUTH_LIMITS.maximumRequestsPerDay - 16,
    "Insufficient unused daily capacity for test.",
  );

  // 2. Ordinary request below the limits.
  const first = await requestCode(ipHash);

  assert.equal(first.success, true);

  console.log("PASS 2: Ordinary OTP request accepted.");

  // 3. Sixteenth request from the same IP.
  await seedChallenges(
    LOYALTY_AUTH_LIMITS.maximumRequestsPerIpPerHour - 1,
    ipHash,
  );

  const ipLimited = await requestCode(ipHash);

  assert.equal(ipLimited.success, false);

  if (!ipLimited.success) {
    assert.equal(ipLimited.reason, "VERIFICATION_IP_RATE_LIMIT");
  }

  console.log("PASS 3: IP hourly limit enforced.");

  // Prepare exactly one remaining global request.
  const currentCount = await prisma.loyaltyVerification.count({
    where: {
      createdAt: {
        gt: new Date(Date.now() - 86_400_000),
      },
    },
  });

  await seedChallenges(
    LOYALTY_AUTH_LIMITS.maximumRequestsPerDay - currentCount - 1,
    otherIpHash,
  );

  // 4. Two simultaneous requests compete for the last slot.
  const concurrentResults = await Promise.all([
    requestCode(randomBytes(32).toString("hex")),
    requestCode(randomBytes(32).toString("hex")),
  ]);

  const accepted = concurrentResults.filter((result) => result.success);

  const rejected = concurrentResults.filter((result) => !result.success);

  assert.equal(accepted.length, 1);
  assert.equal(rejected.length, 1);

  for (const result of rejected) {
    if (!result.success) {
      assert.equal(result.reason, "VERIFICATION_DAILY_LIMIT");
    }
  }

  console.log("PASS 4: Concurrent global limit enforced.");

  // 5. No additional requests after the daily limit.
  const dailyLimited = await requestCode(randomBytes(32).toString("hex"));

  assert.equal(dailyLimited.success, false);

  if (!dailyLimited.success) {
    assert.equal(dailyLimited.reason, "VERIFICATION_DAILY_LIMIT");
  }

  console.log("PASS 5: Global daily limit enforced.");
  console.log("\n5/5 OTP security scenarios passed.");
}

main()
  .catch((error) => {
    console.error(
      "OTP LIMIT TEST FAILED:",
      error instanceof Error ? error.message : "Unknown error",
    );

    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      const deleted = await prisma.loyaltyVerification.deleteMany({
        where: {
          id: { in: fixtureIds },
        },
      });

      console.log(`Cleanup: ${deleted.count} synthetic challenges removed.`);
    } finally {
      await prisma.$disconnect();
    }
  });
