import assert from "node:assert/strict";
import { test } from "node:test";

import {
  LOYALTY_DEFAULTS,
  LOYALTY_PROGRAM_ID,
} from "../src/lib/loyalty/constants";

import {
  validateLoyaltyConfig,
  type LoyaltyConfigInput,
} from "../src/lib/loyalty/validate-config";

const validConfig: LoyaltyConfigInput = {
  id: LOYALTY_PROGRAM_ID,
  ...LOYALTY_DEFAULTS,
};

function expectInvalid(
  changes: Partial<LoyaltyConfigInput>,
  field: keyof LoyaltyConfigInput,
) {
  const result = validateLoyaltyConfig({
    ...validConfig,
    ...changes,
  });

  assert.equal(result.valid, false);

  assert.ok(
    result.errors.some((error) => error.field === field),
    `Expected validation error for ${field}`,
  );
}

test("accepts the approved TEFF Rewards configuration", () => {
  const result = validateLoyaltyConfig(validConfig);

  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
});

test("accepts all supported program statuses", () => {
  for (const status of ["DRAFT", "ACTIVE", "PAUSED"] as const) {
    const result = validateLoyaltyConfig({
      ...validConfig,
      status,
    });

    assert.equal(result.valid, true);
  }
});

test("rejects an invalid singleton identifier", () => {
  expectInvalid({ id: 2 }, "id");
});

test("rejects an empty program name", () => {
  expectInvalid({ name: "   " }, "name");
});

test("rejects an invalid program status", () => {
  expectInvalid(
    {
      status: "INVALID" as LoyaltyConfigInput["status"],
    },
    "status",
  );
});

test("rejects a negative qualifying purchase", () => {
  expectInvalid(
    { minimumQualifyingPurchase: -60000 },
    "minimumQualifyingPurchase",
  );
});

test("rejects fractional financial amounts", () => {
  expectInvalid(
    { minimumQualifyingPurchase: 60000.5 },
    "minimumQualifyingPurchase",
  );
});

test("rejects amounts exceeding PostgreSQL integer limits", () => {
  expectInvalid(
    { rewardMaximumDiscount: 2_147_483_648 },
    "rewardMaximumDiscount",
  );
});

test("rejects zero required stamps", () => {
  expectInvalid({ stampsRequired: 0 }, "stampsRequired");
});

test("rejects multiple stamps per day", () => {
  expectInvalid({ maximumStampsPerDay: 2 }, "maximumStampsPerDay");
});

test("rejects invalid stamp inactivity periods", () => {
  expectInvalid({ stampInactivityDays: 0 }, "stampInactivityDays");
});

test("rejects invalid reward discount percentages", () => {
  for (const percentage of [0, -1, 101, 20.5]) {
    expectInvalid(
      { rewardDiscountPercent: percentage },
      "rewardDiscountPercent",
    );
  }
});

test("rejects invalid maximum reward discounts", () => {
  expectInvalid({ rewardMaximumDiscount: 0 }, "rewardMaximumDiscount");
});

test("rejects invalid redemption minimums", () => {
  expectInvalid({ rewardMinimumPurchase: 0 }, "rewardMinimumPurchase");
});

test("rejects invalid reward validity periods", () => {
  expectInvalid({ rewardValidityDays: 0 }, "rewardValidityDays");
});

test("rejects multiple daily redemptions", () => {
  expectInvalid({ maximumRedemptionsPerDay: 2 }, "maximumRedemptionsPerDay");
});

test("rejects invalid welcome discount percentages", () => {
  expectInvalid({ welcomeDiscountPercent: 101 }, "welcomeDiscountPercent");
});

test("rejects invalid welcome discount limits", () => {
  expectInvalid({ welcomeMaximumDiscount: -1 }, "welcomeMaximumDiscount");
});

test("rejects invalid welcome purchase minimums", () => {
  expectInvalid({ welcomeMinimumPurchase: 0 }, "welcomeMinimumPurchase");
});

test("rejects invalid welcome validity periods", () => {
  expectInvalid({ welcomeValidityDays: 0 }, "welcomeValidityDays");
});

test("preserves technician commission protection", () => {
  expectInvalid(
    { protectTechnicianCommissions: false },
    "protectTechnicianCommissions",
  );
});

test("prevents discount stacking", () => {
  expectInvalid({ allowDiscountStacking: true }, "allowDiscountStacking");
});

test("preserves stamp earning during eligible redemptions", () => {
  expectInvalid({ earnStampsOnRedemption: false }, "earnStampsOnRedemption");
});

test("preserves reward accumulation", () => {
  expectInvalid({ allowRewardAccumulation: false }, "allowRewardAccumulation");
});

test("rejects negative historical lookback periods", () => {
  expectInvalid({ historicalLookbackDays: -1 }, "historicalLookbackDays");
});

test("accepts disabling historical lookback", () => {
  const result = validateLoyaltyConfig({
    ...validConfig,
    historicalLookbackDays: 0,
  });

  assert.equal(result.valid, true);
});

test("rejects invalid configuration revisions", () => {
  expectInvalid({ version: 0 }, "version");
});

test("rejects invalid boolean values", () => {
  expectInvalid(
    {
      whatsappNotificationsEnabled: "true" as unknown as boolean,
    },
    "whatsappNotificationsEnabled",
  );
});

test("returns multiple configuration errors", () => {
  const result = validateLoyaltyConfig({
    ...validConfig,
    stampsRequired: 0,
    rewardDiscountPercent: 101,
    allowDiscountStacking: true,
  });

  assert.equal(result.valid, false);
  assert.equal(result.errors.length, 3);
});
