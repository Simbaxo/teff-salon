import assert from "node:assert/strict";
import { test } from "node:test";

import {
  LOYALTY_DEFAULTS,
  LOYALTY_PROGRAM_ID,
} from "../src/lib/loyalty/constants";

import {
  prepareLoyaltyMilestoneReward,
  prepareLoyaltyWelcomeReward,
  type LoyaltyMilestoneInput,
  type LoyaltyWelcomeInput,
} from "../src/lib/loyalty/reward-issuance";

import type {
  LoyaltyProgramConfig,
  LoyaltyMemberRecord,
  LoyaltyStampRecord,
  LoyaltyFailureReason,
} from "../src/lib/loyalty/types";

const now = new Date("2026-11-25T15:00:00.000Z");
const enrolledAt = new Date("2026-10-01T15:00:00.000Z");

const program: LoyaltyProgramConfig = {
  id: LOYALTY_PROGRAM_ID,
  ...LOYALTY_DEFAULTS,
  status: "ACTIVE",
  launchedAt: enrolledAt,
  pausedAt: null,
  createdAt: enrolledAt,
  updatedAt: now,
};

const member: LoyaltyMemberRecord = {
  id: 1,
  customerId: 10,
  status: "ACTIVE",
  verifiedPhone: "+573001234567",
  phoneVerifiedAt: enrolledAt,
  enrolledAt,
  enrollmentSource: null,
  enrollmentSourceConsentVersion: null,
  enrollmentSourceConsentAt: null,
  lastQualifyingVisitAt: now,
  termsAcceptedAt: enrolledAt,
  termsVersion: "1.0",
  privacyPolicyAcceptedAt: enrolledAt,
  privacyPolicyVersion: "1.0",
  whatsappConsent: false,
  whatsappConsentUpdatedAt: null,
  appointmentWhatsappPreferencePhone: null,
  appointmentWhatsappConsentAt: null,
  suspendedAt: null,
  suspensionReason: null,
  createdAt: enrolledAt,
  updatedAt: now,
};

function stamp(
  id: number,
  changes: Partial<LoyaltyStampRecord> = {},
): LoyaltyStampRecord {
  const earnedAt = new Date(Date.UTC(2026, 10, id, 15));

  return {
    id,
    memberId: member.id,
    saleId: 100 + id,
    rewardId: null,
    status: "AVAILABLE",
    source: "CHECKOUT",
    visitDate: earnedAt.toISOString().slice(0, 10),
    qualifyingAmount: 60000,
    minimumQualifyingPurchase: 60000,
    programVersion: 1,
    earnedAt,
    issuedAt: earnedAt,
    consumedAt: null,
    expiredAt: null,
    reversedAt: null,
    reason: null,
    idempotencyKey: `test-stamp:${id}`,
    createdAt: earnedAt,
    updatedAt: earnedAt,
    ...changes,
  };
}

const fiveStamps = [stamp(1), stamp(2), stamp(3), stamp(4), stamp(5)];

function milestone(changes: Partial<LoyaltyMilestoneInput> = {}) {
  return prepareLoyaltyMilestoneReward({
    program,
    member,
    stamps: fiveStamps,
    now,
    ...changes,
  });
}

function milestoneData(changes: Partial<LoyaltyMilestoneInput> = {}) {
  const result = milestone(changes);

  if (!result.success) {
    throw new Error(result.reason);
  }

  return result.data;
}

function expectMilestoneRejected(
  changes: Partial<LoyaltyMilestoneInput>,
  reason: LoyaltyFailureReason,
) {
  const result = milestone(changes);

  if (result.success) {
    throw new Error("Expected milestone rejection.");
  }

  assert.equal(result.reason, reason);
}

const newMember: LoyaltyMemberRecord = {
  ...member,
  enrolledAt: now,
  phoneVerifiedAt: now,
  termsAcceptedAt: now,
  privacyPolicyAcceptedAt: now,
  lastQualifyingVisitAt: null,
  createdAt: now,
};

function welcome(changes: Partial<LoyaltyWelcomeInput> = {}) {
  return prepareLoyaltyWelcomeReward({
    program,
    member: newMember,
    isNewCustomer: true,
    alreadyIssuedWelcomeReward: false,
    now,
    ...changes,
  });
}

function expectWelcomeRejected(
  changes: Partial<LoyaltyWelcomeInput>,
  reason: LoyaltyFailureReason,
) {
  const result = welcome(changes);

  if (result.success) {
    throw new Error("Expected welcome rejection.");
  }

  assert.equal(result.reason, reason);
}

test("issues a reward after five available stamps", () => {
  const reward = milestoneData();

  assert.equal(reward.type, "VISIT_MILESTONE");
  assert.equal(reward.status, "AVAILABLE");
  assert.equal(reward.discountPercent, 20);
  assert.equal(reward.requiredStamps, 5);
  assert.deepEqual(reward.stampIds, [1, 2, 3, 4, 5]);
});

test("preserves the approved reward financial terms", () => {
  const reward = milestoneData();

  assert.equal(reward.maximumDiscount, 40000);
  assert.equal(reward.minimumPurchase, 60000);
  assert.equal(reward.protectTechnicianCommissions, true);
});

test("calculates the 60-day reward expiration", () => {
  const reward = milestoneData();

  assert.equal(reward.expiresAt.toISOString(), "2027-01-24T15:00:00.000Z");
});

test("rejects four available stamps", () => {
  expectMilestoneRejected(
    { stamps: fiveStamps.slice(0, 4) },
    "INSUFFICIENT_STAMPS",
  );
});

test("rejects an empty stamp collection", () => {
  expectMilestoneRejected({ stamps: [] }, "INSUFFICIENT_STAMPS");
});

test("selects the oldest five stamps", () => {
  const reward = milestoneData({
    stamps: [stamp(6), ...fiveStamps].reverse(),
  });

  assert.deepEqual(reward.stampIds, [1, 2, 3, 4, 5]);
});

test("generates a deterministic reward idempotency key", () => {
  const first = milestoneData();

  const second = milestoneData({
    stamps: [...fiveStamps].reverse(),
  });

  assert.equal(first.idempotencyKey, second.idempotencyKey);

  assert.equal(first.idempotencyKey, "loyalty-milestone:1:1-2-3-4-5");
});

test("does not mutate the supplied stamp collection", () => {
  const stamps = [...fiveStamps].reverse();

  milestoneData({ stamps });

  assert.deepEqual(
    stamps.map((item) => item.id),
    [5, 4, 3, 2, 1],
  );
});

test("does not reuse consumed stamps", () => {
  expectMilestoneRejected(
    {
      stamps: [
        stamp(1, {
          status: "CONSUMED",
          rewardId: 99,
          consumedAt: now,
        }),
        ...fiveStamps.slice(1),
      ],
    },
    "INSUFFICIENT_STAMPS",
  );
});

test("does not count expired stamps", () => {
  expectMilestoneRejected(
    {
      stamps: [
        stamp(1, {
          status: "EXPIRED",
          expiredAt: now,
        }),
        ...fiveStamps.slice(1),
      ],
    },
    "INSUFFICIENT_STAMPS",
  );
});

test("does not count reversed stamps", () => {
  expectMilestoneRejected(
    {
      stamps: [
        stamp(1, {
          status: "REVERSED",
          reversedAt: now,
        }),
        ...fiveStamps.slice(1),
      ],
    },
    "INSUFFICIENT_STAMPS",
  );
});

test("rejects duplicate stamp identifiers", () => {
  expectMilestoneRejected(
    {
      stamps: [...fiveStamps, stamp(1)],
    },
    "REQUIRES_OWNER_REVIEW",
  );
});

test("rejects duplicate available visit dates", () => {
  expectMilestoneRejected(
    {
      stamps: [
        ...fiveStamps,
        stamp(6, {
          visitDate: fiveStamps[0].visitDate,
        }),
      ],
    },
    "REQUIRES_OWNER_REVIEW",
  );
});

test("rejects stamps belonging to another member", () => {
  expectMilestoneRejected(
    {
      stamps: [...fiveStamps, stamp(6, { memberId: 2 })],
    },
    "CUSTOMER_NOT_ELIGIBLE",
  );
});

test("rejects available stamps already linked to rewards", () => {
  expectMilestoneRejected(
    {
      stamps: [stamp(1, { rewardId: 99 }), ...fiveStamps.slice(1)],
    },
    "REQUIRES_OWNER_REVIEW",
  );
});

test("rejects stamps earned in the future", () => {
  expectMilestoneRejected(
    {
      stamps: [
        stamp(1, {
          earnedAt: new Date("2027-01-01"),
        }),
        ...fiveStamps.slice(1),
      ],
    },
    "REQUIRES_OWNER_REVIEW",
  );
});

test("rejects rewards when stamps expired through inactivity", () => {
  expectMilestoneRejected(
    {
      member: {
        ...member,
        lastQualifyingVisitAt: new Date("2025-11-25T15:00:00.000Z"),
      },
    },
    "INSUFFICIENT_STAMPS",
  );
});

test("requires a last qualifying visit for available stamps", () => {
  expectMilestoneRejected(
    {
      member: {
        ...member,
        lastQualifyingVisitAt: null,
      },
    },
    "REQUIRES_OWNER_REVIEW",
  );
});

test("rejects milestone issuance in DRAFT mode", () => {
  expectMilestoneRejected(
    {
      program: { ...program, status: "DRAFT" },
    },
    "PROGRAM_INACTIVE",
  );
});

test("rejects milestone issuance in PAUSED mode", () => {
  expectMilestoneRejected(
    {
      program: { ...program, status: "PAUSED" },
    },
    "PROGRAM_PAUSED",
  );
});

test("rejects suspended memberships", () => {
  expectMilestoneRejected(
    {
      member: { ...member, status: "SUSPENDED" },
    },
    "MEMBER_SUSPENDED",
  );
});

test("requires verified phone ownership", () => {
  expectMilestoneRejected(
    {
      member: { ...member, verifiedPhone: null },
    },
    "PHONE_NOT_VERIFIED",
  );
});

test("requires accepted program terms", () => {
  expectMilestoneRejected(
    {
      member: { ...member, termsAcceptedAt: null },
    },
    "CONSENT_REQUIRED",
  );
});

test("does not require optional WhatsApp consent", () => {
  assert.equal(milestone().success, true);
});

test("snapshots the current program version", () => {
  const reward = milestoneData({
    program: { ...program, version: 2 },
  });

  assert.equal(reward.programVersion, 2);
});

test("uses the configured reward cap for new rewards", () => {
  const reward = milestoneData({
    program: {
      ...program,
      rewardMaximumDiscount: 30000,
    },
  });

  assert.equal(reward.maximumDiscount, 30000);
});

test("supports a configurable stamp threshold", () => {
  const reward = milestoneData({
    program: { ...program, stampsRequired: 3 },
  });

  assert.equal(reward.requiredStamps, 3);
  assert.deepEqual(reward.stampIds, [1, 2, 3]);
});

test("rejects invalid program configuration", () => {
  expectMilestoneRejected(
    {
      program: { ...program, stampsRequired: 0 },
    },
    "PROGRAM_NOT_CONFIGURED",
  );
});

test("issues a welcome reward to a genuinely new customer", () => {
  const result = welcome();

  if (!result.success) {
    throw new Error(result.reason);
  }

  assert.equal(result.data.type, "WELCOME");
  assert.equal(result.data.discountPercent, 10);
  assert.equal(result.data.maximumDiscount, 20000);
  assert.equal(result.data.minimumPurchase, 60000);
  assert.equal(result.data.requiredStamps, 0);
  assert.deepEqual(result.data.stampIds, []);
  assert.equal(result.data.protectTechnicianCommissions, false);
});

test("calculates welcome expiration from enrollment", () => {
  const result = welcome({
    now: new Date("2026-11-26T15:00:00.000Z"),
  });

  if (!result.success) {
    throw new Error(result.reason);
  }

  assert.equal(result.data.expiresAt.toISOString(), "2026-12-25T15:00:00.000Z");
});

test("generates a lifetime welcome idempotency key", () => {
  const result = welcome();

  if (!result.success) {
    throw new Error(result.reason);
  }

  assert.equal(result.data.idempotencyKey, "loyalty-welcome:1");
});

test("rejects existing customers for welcome rewards", () => {
  expectWelcomeRejected(
    { isNewCustomer: false },
    "WELCOME_REWARD_NOT_ELIGIBLE",
  );
});

test("rejects repeat welcome reward issuance", () => {
  expectWelcomeRejected(
    { alreadyIssuedWelcomeReward: true },
    "WELCOME_REWARD_ALREADY_ISSUED",
  );
});

test("rejects disabled welcome promotions", () => {
  expectWelcomeRejected(
    {
      program: {
        ...program,
        welcomeDiscountEnabled: false,
      },
    },
    "WELCOME_REWARD_NOT_ELIGIBLE",
  );
});

test("rejects expired welcome eligibility", () => {
  expectWelcomeRejected(
    {
      now: new Date("2026-12-25T15:00:00.000Z"),
    },
    "REWARD_EXPIRED",
  );
});

test("rejects welcome issuance in DRAFT mode", () => {
  expectWelcomeRejected(
    {
      program: { ...program, status: "DRAFT" },
    },
    "PROGRAM_INACTIVE",
  );
});

test("rejects welcome issuance in PAUSED mode", () => {
  expectWelcomeRejected(
    {
      program: { ...program, status: "PAUSED" },
    },
    "PROGRAM_PAUSED",
  );
});

test("rejects welcome issuance for suspended members", () => {
  expectWelcomeRejected(
    {
      member: {
        ...newMember,
        status: "SUSPENDED",
      },
    },
    "MEMBER_SUSPENDED",
  );
});
