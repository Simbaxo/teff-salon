import assert from "node:assert/strict";

import { isLoyaltyAuthEnabled } from "../../../src/lib/loyalty/auth-enabled";
import { getLoyaltyRequestIpHash } from "../../../src/lib/loyalty/request-identity";
import { deliverLoyaltyVerification } from "../../../src/lib/loyalty/verification-delivery";

const env = process.env;

function configureProduction() {
  Object.assign(env, {
    NODE_ENV: "production",
    VERCEL: "1",
    VERCEL_ENV: "production",
    VERCEL_TARGET_ENV: "production",
    TEFF_LOYALTY_AUTH_ENABLED: "true",
    TEFF_LOYALTY_AUTH_SECRET: "local-security-test-secret-not-for-production",
  });
}

function configureLocal() {
  delete env.VERCEL;
  delete env.VERCEL_ENV;
  delete env.VERCEL_TARGET_ENV;

  Object.assign(env, {
    NODE_ENV: "test",
    TEFF_LOYALTY_AUTH_ENABLED: "true",
    DATABASE_URL:
      "postgresql://teff_local:unused@127.0.0.1:5433/teff_rewards_history_test?sslmode=disable",
  });
}

function hashIp(ip: string): string {
  return getLoyaltyRequestIpHash(
    new Request("https://teffbeauty.com", {
      headers: {
        "x-vercel-forwarded-for": ip,
      },
    }),
  );
}

async function main() {
  configureProduction();

  assert.equal(isLoyaltyAuthEnabled(), true);
  console.log("PASS 1: Production authentication allowed.");

  env.TEFF_LOYALTY_AUTH_ENABLED = "false";

  assert.equal(isLoyaltyAuthEnabled(), false);
  console.log("PASS 2: Disabled authentication blocked.");

  configureProduction();

  env.VERCEL_ENV = "preview";
  env.VERCEL_TARGET_ENV = "preview";

  assert.equal(isLoyaltyAuthEnabled(), false);
  console.log("PASS 3: Preview authentication blocked.");

  env.TEFF_LOYALTY_DELIVERY_MODE = "waia";

  // This must reject before contacting WAIA.
  await assert.rejects(
    () =>
      deliverLoyaltyVerification({
        challengeId: "00000000-0000-4000-8000-000000000001",
        phone: "+12025560199",
        code: "123456",
        expiresAt: new Date(Date.now() + 300_000),
      }),
    /LOYALTY_WAIA_ENVIRONMENT_NOT_ALLOWED/,
  );

  console.log("PASS 4: Preview WhatsApp delivery blocked.");

  configureLocal();

  assert.equal(isLoyaltyAuthEnabled(), true);
  console.log("PASS 5: Isolated local authentication allowed.");

  env.DATABASE_URL = "postgresql://test:unused@example.invalid/database";

  assert.equal(isLoyaltyAuthEnabled(), false);
  console.log("PASS 6: Remote database configuration blocked.");

  configureProduction();

  assert.equal(hashIp("2001:0db8:0:0:0:0:0:1"), hashIp("2001:db8::1"));

  console.log("PASS 7: Equivalent IPv6 addresses normalized.");

  assert.equal(hashIp("192.0.2.1"), hashIp("::ffff:192.0.2.1"));

  assert.equal(hashIp("192.0.2.1"), hashIp("::ffff:c000:201"));

  console.log("PASS 8: IPv4-mapped IPv6 addresses normalized.");

  assert.throws(
    () => getLoyaltyRequestIpHash(new Request("https://teffbeauty.com")),
    /LOYALTY_REQUEST_IP_UNAVAILABLE/,
  );

  console.log("PASS 9: Missing trusted IP rejected.");

  console.log("\n9/9 authentication security scenarios passed.");
  console.log("Database connections: NONE");
  console.log("WhatsApp messages: NONE");
}

// Prevent any accidental external HTTP requests.
globalThis.fetch = async () => {
  throw new Error("EXTERNAL_NETWORK_DISABLED_DURING_TEST");
};

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
