import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { getLoyaltyRequestIpHash } from "../../src/lib/loyalty/request-identity";
import { LOYALTY_WALLET_RATE_LIMITS } from "../../src/lib/loyalty/wallet-rate-limit";
import { test } from "node:test";
import { publishAppleWalletPassRevision } from "../../src/lib/loyalty/apple-wallet/update-tags";
import {
  lockLoyaltyMember,
  lockLoyaltyProgramForOperation,
} from "../../src/lib/loyalty/locks";
import { hashAppleWalletAuthenticationToken } from "../../src/lib/loyalty/wallet-security";
import { getSafeTestDatabaseUrl } from "../helpers/test-database";

test("Apple Wallet registers, discovers, publishes, and unregisters a pass", async () => {
  const databaseUrl = new URL(getSafeTestDatabaseUrl());

  // The shared test helper also supports a remote test branch.
  assert.equal(databaseUrl.hostname, "127.0.0.1");
  assert.equal(databaseUrl.port, "5433");
  assert.equal(databaseUrl.username, "teff_local");
  assert.equal(databaseUrl.pathname, "/teff_rewards_history_test");
  assert.equal(databaseUrl.search, "?sslmode=disable");

  const passTypeIdentifier = "pass.com.teffbeauty.test";
  const authSecret = randomBytes(32).toString("hex");
  process.env.TEFF_LOYALTY_AUTH_SECRET = authSecret;
  process.env.TEFF_LOYALTY_APPLE_WALLET_ENABLED = "true";
  process.env.TEFF_LOYALTY_APPLE_PASS_TYPE_IDENTIFIER = passTypeIdentifier;
  process.env.TEFF_LOYALTY_APPLE_TEAM_IDENTIFIER = "TEFFTEST01";

  // Import the handlers and shared client only after checking the database URL.
  const { prisma } = await import("../../src/lib/prisma");
  const { GET } =
    await import("../../src/app/api/wallet/apple/v1/devices/[deviceLibraryIdentifier]/registrations/[passTypeIdentifier]/route");
  const { POST, DELETE } =
    await import("../../src/app/api/wallet/apple/v1/devices/[deviceLibraryIdentifier]/registrations/[passTypeIdentifier]/[serialNumber]/route");

  const { GET: getPass } =
    await import("../../src/app/api/wallet/apple/v1/passes/[passTypeIdentifier]/[serialNumber]/route");

  function rateLimitKey(scope: string, identity: string) {
    return createHmac("sha256", authSecret)
      .update(`teff-wallet-rate-limit:v1:APPLE:${scope}:${identity}`)
      .digest("hex");
  }

  const requestIpHash = getLoyaltyRequestIpHash(
    new Request("https://example.test"),
  );
  const ipLimitKey = rateLimitKey("appleWebServiceIpMinute", requestIpHash);
  const rateLimitKeys = [ipLimitKey];

  const deviceLibraryIdentifier = randomUUID();
  const token = randomBytes(32).toString("base64url");
  let fixture:
    | { customerId: number; memberId: number; serialNumber: string }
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

    const initialCounter =
      await prisma.loyaltyWalletAppleUpdateCounter.findUniqueOrThrow({
        where: { id: 1 },
      });

    const created = await prisma.$transaction(async (tx) => {
      const customer = await tx.customer.create({
        data: { name: `Apple Wallet Test ${randomUUID()}` },
      });

      const member = await tx.loyaltyMember.create({
        data: { customerId: customer.id },
      });

      const pass = await tx.loyaltyWalletPass.create({
        data: {
          memberId: member.id,
          provider: "APPLE",
          identityFingerprint: randomBytes(32).toString("hex"),
          authenticationTokenHash: hashAppleWalletAuthenticationToken(token),
        },
      });

      return {
        customerId: customer.id,
        memberId: member.id,
        serialNumber: pass.id,
      };
    });

    fixture = created;

    const discoveryParams = { deviceLibraryIdentifier, passTypeIdentifier };
    const registrationContext = {
      params: Promise.resolve({
        ...discoveryParams,
        serialNumber: created.serialNumber,
      }),
    };
    const endpoint =
      `https://example.test/api/wallet/apple/v1/devices/` +
      `${deviceLibraryIdentifier}/registrations/${passTypeIdentifier}`;

    function register(pushToken: string, authorizationToken = token) {
      return POST(
        new Request(`${endpoint}/${created.serialNumber}`, {
          method: "POST",
          headers: {
            Authorization: `ApplePass ${authorizationToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ pushToken }),
        }),
        registrationContext,
      );
    }

    function discover(cursor?: string, deviceId = deviceLibraryIdentifier) {
      const url = new URL(endpoint);

      if (cursor !== undefined) {
        url.searchParams.set("passesUpdatedSince", cursor);
      }

      return GET(new Request(url), {
        params: Promise.resolve({
          ...discoveryParams,
          deviceLibraryIdentifier: deviceId,
        }),
      });
    }

    assert.equal(
      (await register("test-push", randomBytes(32).toString("base64url")))
        .status,
      401,
    );
    assert.equal((await discover()).status, 204);

    assert.equal((await register("test-push")).status, 201);
    assert.equal((await register("rotated-test-push")).status, 200);

    const device = await prisma.loyaltyWalletAppleDevice.findUniqueOrThrow({
      where: { deviceLibraryIdentifier },
      include: { registrations: true },
    });

    assert.equal(device.pushToken, "rotated-test-push");
    assert.equal(device.registrations.length, 1);

    const first = await discover(initialCounter.lastTag.toString());
    assert.equal(first.status, 200);
    assert.match(first.headers.get("cache-control") ?? "", /no-store/);

    const firstBody = await first.json();
    assert.deepEqual(firstBody.serialNumbers, [created.serialNumber]);
    assert.match(firstBody.lastUpdated, /^\d+$/);
    assert.equal((await discover(firstBody.lastUpdated)).status, 204);
    assert.equal((await discover("invalid")).status, 400);
    assert.equal((await discover(undefined, randomUUID())).status, 204);

    function publish(revision: number) {
      return prisma.$transaction(async (tx) => {
        await lockLoyaltyProgramForOperation(tx);
        await lockLoyaltyMember(tx, created.memberId);

        return publishAppleWalletPassRevision(tx, {
          passId: created.serialNumber,
          revision,
        });
      });
    }

    assert.equal((await publish(2)).status, "REVISION_CHANGED");

    const published = await publish(1);
    assert.equal(published.status, "PUBLISHED");

    const repeated = await publish(1);
    assert.equal(repeated.status, "ALREADY_PUBLISHED");

    if (
      published.status === "PUBLISHED" &&
      repeated.status === "ALREADY_PUBLISHED"
    ) {
      assert.equal(repeated.updateTag, published.updateTag);
    }

    const updated = await discover(firstBody.lastUpdated);
    assert.equal(updated.status, 200);
    assert.deepEqual((await updated.json()).serialNumbers, [
      created.serialNumber,
    ]);

    const removed = await DELETE(
      new Request(`${endpoint}/${created.serialNumber}`, {
        method: "DELETE",
        headers: { Authorization: `ApplePass ${token}` },
      }),
      registrationContext,
    );

    assert.equal(removed.status, 200);
    assert.equal((await discover()).status, 204);

    const passLimitKey = rateLimitKey(
      "appleWebServicePassMinute",
      created.serialNumber,
    );
    rateLimitKeys.push(passLimitKey);

    const windowStartedAt = new Date();
    const expiresAt = new Date(windowStartedAt.getTime() + 60_000);

    await prisma.loyaltyWalletRateLimit.create({
      data: {
        key: passLimitKey,
        count: LOYALTY_WALLET_RATE_LIMITS.appleWebServicePassMinute.maximum,
        windowStartedAt,
        expiresAt,
      },
    });

    const passUrl =
      `https://example.test/api/wallet/apple/v1/passes/` +
      `${passTypeIdentifier}/${created.serialNumber}`;
    const passContext = {
      params: Promise.resolve({
        passTypeIdentifier,
        serialNumber: created.serialNumber,
      }),
    };

    function requestUpdatedPass(passToken: string) {
      return getPass(
        new Request(passUrl, {
          headers: { Authorization: `ApplePass ${passToken}` },
        }),
        passContext,
      );
    }

    const wrongToken = randomBytes(32).toString("base64url");
    assert.equal((await requestUpdatedPass(wrongToken)).status, 401);

    const passLimited = await requestUpdatedPass(token);
    assert.equal(passLimited.status, 429);
    assert.match(passLimited.headers.get("retry-after") ?? "", /^[1-9]\d*$/);
    assert.equal(await passLimited.text(), "");

    await prisma.loyaltyWalletRateLimit.update({
      where: { key: ipLimitKey },
      data: {
        count: LOYALTY_WALLET_RATE_LIMITS.appleWebServiceIpMinute.maximum,
        windowStartedAt,
        expiresAt,
      },
    });

    const ipLimited = await discover();
    assert.equal(ipLimited.status, 429);
    assert.match(ipLimited.headers.get("retry-after") ?? "", /^[1-9]\d*$/);
    assert.equal(await ipLimited.text(), "");

    assert.equal(
      await prisma.loyaltyWalletAppleDevice.count({
        where: { deviceLibraryIdentifier },
      }),
      0,
    );
  } finally {
    try {
      await prisma.loyaltyWalletRateLimit.deleteMany({
        where: { key: { in: rateLimitKeys } },
      });

      if (fixture) {
        const { customerId, memberId, serialNumber } = fixture;

        await prisma.$transaction([
          prisma.loyaltyWalletAppleDevice.deleteMany({
            where: { deviceLibraryIdentifier },
          }),
          prisma.loyaltyWalletPass.deleteMany({ where: { id: serialNumber } }),
          prisma.loyaltyMember.deleteMany({ where: { id: memberId } }),
          prisma.customer.deleteMany({ where: { id: customerId } }),
        ]);
      }
    } finally {
      await prisma.$disconnect();
    }
  }
});
