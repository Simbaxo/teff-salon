import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildLoyaltyWaiaTemplate,
  type LoyaltyWaiaTemplateInput,
} from "../src/lib/loyalty/notification-waia-templates";

const expiresAt = new Date("2027-03-04T02:00:00.000Z");

const reward = {
  discountPercent: 20,
  maximumDiscount: 40_000,
  minimumPurchase: 60_000,
  requiredStamps: 5,
  expiresAt,
};

test("maps welcome to the approved WAIA template", () => {
  assert.deepEqual(
    buildLoyaltyWaiaTemplate({
      type: "WELCOME",
    }),
    {
      template: "teff_rewards_bienvenida",
      language: "es_CO",
      components: [],
    },
  );
});

test("maps unlocked reward with Colombian expiration date", () => {
  assert.deepEqual(
    buildLoyaltyWaiaTemplate({
      type: "REWARD_UNLOCKED",
      reward,
    }),
    {
      template: "teff_rewards_recompensa_disponible",
      language: "es_CO",
      components: [
        {
          type: "body",
          parameters: [{ type: "text", text: "3 de marzo de 2027" }],
        },
      ],
    },
  );
});

test("maps reward expiration parameters in approved order", () => {
  assert.deepEqual(
    buildLoyaltyWaiaTemplate({
      type: "REWARD_EXPIRING_7_DAYS",
      reward,
    }),
    {
      template: "teff_rewards_recompensa_por_vencer",
      language: "es_CO",
      components: [
        {
          type: "body",
          parameters: [
            { type: "text", text: "20" },
            { type: "text", text: "40.000" },
            { type: "text", text: "60.000" },
            { type: "text", text: "3 de marzo de 2027" },
          ],
        },
      ],
    },
  );
});

test("maps stamp expiration reminder", () => {
  assert.deepEqual(
    buildLoyaltyWaiaTemplate({
      type: "STAMPS_EXPIRING_30_DAYS",
      expiresAt,
    }),
    {
      template: "teff_rewards_sellos_por_vencer",
      language: "es_CO",
      components: [
        {
          type: "body",
          parameters: [{ type: "text", text: "3 de marzo de 2027" }],
        },
      ],
    },
  );
});

test("rejects reward terms that differ from the fixed template", () => {
  const mismatches = [
    { requiredStamps: 6 },
    { discountPercent: 25 },
    { maximumDiscount: 50_000 },
    { minimumPurchase: 70_000 },
  ];

  for (const mismatch of mismatches) {
    assert.throws(
      () =>
        buildLoyaltyWaiaTemplate({
          type: "REWARD_UNLOCKED",
          reward: {
            ...reward,
            ...mismatch,
          },
        }),
      /LOYALTY_WAIA_TEMPLATE_TERMS_MISMATCH/,
    );
  }
});

test("supports different issued reward terms in expiration reminders", () => {
  const result = buildLoyaltyWaiaTemplate({
    type: "REWARD_EXPIRING_7_DAYS",
    reward: {
      ...reward,
      discountPercent: 10,
      maximumDiscount: 20_000,
    },
  });

  assert.deepEqual(result.components, [
    {
      type: "body",
      parameters: [
        { type: "text", text: "10" },
        { type: "text", text: "20.000" },
        { type: "text", text: "60.000" },
        { type: "text", text: "3 de marzo de 2027" },
      ],
    },
  ]);
});

test("rejects invalid expiration dates", () => {
  assert.throws(
    () =>
      buildLoyaltyWaiaTemplate({
        type: "STAMPS_EXPIRING_30_DAYS",
        expiresAt: new Date("invalid"),
      }),
    /LOYALTY_WAIA_INVALID_EXPIRATION/,
  );
});

test("rejects invalid financial amounts", () => {
  for (const amount of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    assert.throws(
      () =>
        buildLoyaltyWaiaTemplate({
          type: "REWARD_EXPIRING_7_DAYS",
          reward: {
            ...reward,
            maximumDiscount: amount,
          },
        }),
      /LOYALTY_WAIA_INVALID_AMOUNT/,
    );
  }
});

test("rejects invalid discount percentages", () => {
  for (const discountPercent of [0, -1, 100, 2.5, NaN]) {
    assert.throws(
      () =>
        buildLoyaltyWaiaTemplate({
          type: "REWARD_EXPIRING_7_DAYS",
          reward: {
            ...reward,
            discountPercent,
          },
        }),
      /LOYALTY_WAIA_INVALID_DISCOUNT/,
    );
  }
});

test("rejects digital-card-only notification types", () => {
  for (const type of ["STAMP_EARNED", "REWARD_EXPIRING_1_DAY"]) {
    assert.throws(
      () =>
        buildLoyaltyWaiaTemplate({
          type,
        } as unknown as LoyaltyWaiaTemplateInput),
      /LOYALTY_WAIA_UNSUPPORTED_TEMPLATE/,
    );
  }
});
