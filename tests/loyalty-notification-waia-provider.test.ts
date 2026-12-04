import assert from "node:assert/strict";
import { test } from "node:test";

import { deliverLoyaltyNotificationViaWaia } from "../src/lib/loyalty/notification-waia-provider";

import type { LoyaltyNotificationDeliveryInput } from "../src/lib/loyalty/notification-delivery-adapter";

test("WAIA Rewards delivery contract and safety safeguards", async () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  const requests: RequestInit[] = [];

  const input: LoyaltyNotificationDeliveryInput = {
    notificationId: 1,
    type: "WELCOME",
    recipientPhone: "+12025550100",
    title: "Bienvenida",
    message: "Notificación sintética.",
    actionUrl: "https://teffbeauty.com/rewards",
    templateInput: {
      type: "WELCOME",
    },
    idempotencyKey: "synthetic-rewards-notification:1",
  };

  let responseStatus = 202;
  let uncertain = false;

  // Replace fetch before simulating any production settings.
  // No request can reach the real WAIA API.
  globalThis.fetch = async (url, options) => {
    assert.equal(String(url), "https://api.waiaconnect.com/v1/messages");

    requests.push(options ?? {});

    if (uncertain) {
      throw new Error("Simulated connection failure");
    }

    return Response.json(
      {
        id: "msg_12345678-1234-4234-8234-123456789012",
        status: "queued",
      },
      { status: responseStatus },
    );
  };

  try {
    Object.assign(process.env, {
      NODE_ENV: "production",
      VERCEL: "1",
      VERCEL_ENV: "production",
      VERCEL_TARGET_ENV: "production",
      TEFF_LOYALTY_NOTIFICATION_WORKER_ENABLED: "true",
      TEFF_LOYALTY_NOTIFICATION_DELIVERY_MODE: "waia",
      TEFF_LOYALTY_WHATSAPP_SEND_ENABLED: "false",
      WAIA_API_KEY: "wc_live_synthetic_test_only",
      WAIA_CONNECTION_ID: "conn_synthetic_test_only",
    });

    // Live sending is disabled by default.
    const disabled = await deliverLoyaltyNotificationViaWaia(input);

    assert.equal(disabled.accepted, false);
    assert.equal(requests.length, 0);

    // Enable only inside this mocked test process.
    process.env.TEFF_LOYALTY_WHATSAPP_SEND_ENABLED = "true";

    const accepted = await deliverLoyaltyNotificationViaWaia(input);

    assert.deepEqual(accepted, {
      accepted: true,
      providerMessageId: "msg_12345678-1234-4234-8234-123456789012",
    });

    const firstRequest = requests[0];
    const firstHeaders = new Headers(firstRequest.headers);

    const key = firstHeaders.get("Idempotency-Key");

    assert.ok(key);

    assert.match(
      key,
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );

    assert.deepEqual(JSON.parse(String(firstRequest.body)), {
      connectionId: "conn_synthetic_test_only",
      to: "12025550100",
      type: "template",
      template: {
        name: "teff_rewards_bienvenida",
        language: "es_CO",
        components: [],
      },
    });

    // Repeated attempts must retain the same provider key.
    await deliverLoyaltyNotificationViaWaia(input);

    assert.equal(new Headers(requests[1].headers).get("Idempotency-Key"), key);

    responseStatus = 429;

    assert.deepEqual(await deliverLoyaltyNotificationViaWaia(input), {
      accepted: false,
      reason: "PROVIDER_RATE_LIMITED",
      retryable: true,
    });

    responseStatus = 422;

    assert.deepEqual(await deliverLoyaltyNotificationViaWaia(input), {
      accepted: false,
      reason: "PROVIDER_REJECTED",
      retryable: false,
    });

    responseStatus = 500;

    assert.deepEqual(await deliverLoyaltyNotificationViaWaia(input), {
      accepted: false,
      reason: "PROVIDER_TIMEOUT_UNCERTAIN",
      retryable: false,
    });

    uncertain = true;

    assert.deepEqual(await deliverLoyaltyNotificationViaWaia(input), {
      accepted: false,
      reason: "PROVIDER_TIMEOUT_UNCERTAIN",
      retryable: false,
    });

    // Preview deployments must not send messages.
    const previousCount = requests.length;

    process.env.VERCEL_ENV = "preview";

    const preview = await deliverLoyaltyNotificationViaWaia(input);

    assert.equal(preview.accepted, false);
    assert.equal(requests.length, previousCount);
  } finally {
    globalThis.fetch = originalFetch;

    for (const key of Object.keys(process.env)) {
      if (!(key in originalEnv)) {
        delete process.env[key];
      }
    }

    Object.assign(process.env, originalEnv);
  }
});
