import assert from "node:assert/strict";
import { test } from "node:test";

import type { Prisma, LoyaltyReward } from "../src/generated/prisma/client";

import { createMilestoneHistoryFixtures } from "./helpers/loyalty-milestone-history";

import { hasRestrictedMilestoneHistory } from "../src/lib/loyalty/milestone-redemption-history";

import type { LoyaltyPendingReview } from "../src/lib/loyalty/review-restrictions";

const now = new Date("2026-11-25T15:00:00.000Z");

const reward: LoyaltyReward = {
  id: 100,
  memberId: 1,
  type: "VISIT_MILESTONE",
  status: "AVAILABLE",

  discountPercent: 20,
  maximumDiscount: 40000,
  minimumPurchase: 60000,
  protectTechnicianCommissions: true,

  programVersion: 1,
  requiredStamps: 5,

  earnedAt: new Date("2026-11-10T15:00:00.000Z"),
  issuedAt: new Date("2026-11-10T15:00:00.000Z"),
  expiresAt: new Date("2027-01-09T15:00:00.000Z"),
  validityDays: 60,

  redeemedAt: null,
  expiredAt: null,
  revokedAt: null,
  reason: null,

  idempotencyKey: "loyalty-milestone:1:1-2-3-4-5",

  createdAt: now,
  updatedAt: now,
};

function createReview(saleId: number): LoyaltyPendingReview {
  return {
    id: 1,
    memberId: null,
    saleId,

    rewardId: null,
    stampId: null,
    redemptionId: null,

    type: "AMBIGUOUS_CUSTOMER_ATTRIBUTION",
  };
}

function createDatabase() {
  const history = createMilestoneHistoryFixtures([reward]);

  const reviews: LoyaltyPendingReview[] = [];

  const calls: string[] = [];

  let failReviewRead = false;

  const tx = {
    loyaltyStamp: {
      findMany: async (args: { where: { rewardId: number } }) => {
        calls.push("FIND_STAMPS");

        return structuredClone(
          history.stamps.filter(
            (stamp) => stamp.rewardId === args.where.rewardId,
          ),
        );
      },
    },

    loyaltyQualifyingVisit: {
      findUnique: async (args: {
        where: {
          memberId_saleId: {
            memberId: number;
            saleId: number;
          };
        };
      }) => {
        calls.push("FIND_VISIT");

        const identity = args.where.memberId_saleId;

        return structuredClone(
          history.visits.find(
            (visit) =>
              visit.memberId === identity.memberId &&
              visit.saleId === identity.saleId,
          ) ?? null,
        );
      },
    },

    loyaltyReviewCase: {
      findMany: async (args: {
        where: {
          saleId: { in: number[] };
        };
      }) => {
        calls.push("FIND_HISTORICAL_REVIEWS");

        if (failReviewRead) {
          throw new Error("Historical restriction lookup failed");
        }

        return structuredClone(
          reviews.filter((review) =>
            args.where.saleId.in.includes(review.saleId),
          ),
        );
      },
    },
  } as unknown as Prisma.TransactionClient;

  return {
    tx,
    history,
    reviews,
    calls,

    failReviewLookup() {
      failReviewRead = true;
    },
  };
}

test("allows a milestone supported by its original qualifying history", async () => {
  const db = createDatabase();

  assert.equal(await hasRestrictedMilestoneHistory(db.tx, reward), false);
});

test("blocks unknown-member reviews on original milestone sales", async () => {
  const db = createDatabase();

  db.reviews.push(createReview(db.history.visits[2].saleId));

  assert.equal(await hasRestrictedMilestoneHistory(db.tx, reward), true);
});

test("preserves milestone eligibility during unrelated historical reviews", async () => {
  const db = createDatabase();

  db.reviews.push(createReview(99999));

  assert.equal(await hasRestrictedMilestoneHistory(db.tx, reward), false);
});

test("blocks milestones containing individually disputed stamps", async () => {
  const db = createDatabase();

  assert.equal(await hasRestrictedMilestoneHistory(db.tx, reward, [3]), true);
});

test("blocks milestones with missing original stamps", async () => {
  const db = createDatabase();

  db.history.stamps.pop();

  assert.equal(await hasRestrictedMilestoneHistory(db.tx, reward), true);
});

test("blocks milestones with reversed qualifying visits", async () => {
  const db = createDatabase();

  db.history.visits[2].status = "REVERSED";

  assert.equal(await hasRestrictedMilestoneHistory(db.tx, reward), true);
});

test("blocks substituted original milestone stamp identities", async () => {
  const db = createDatabase();

  db.history.stamps[0].id = 99;

  assert.equal(await hasRestrictedMilestoneHistory(db.tx, reward), true);
});

test("fails safely when historical restrictions cannot be loaded", async () => {
  const db = createDatabase();

  db.failReviewLookup();

  await assert.rejects(
    () => hasRestrictedMilestoneHistory(db.tx, reward),
    /Historical restriction lookup failed/,
  );
});

test("loads historical sale restrictions in one batched query", async () => {
  const db = createDatabase();

  await hasRestrictedMilestoneHistory(db.tx, reward);

  assert.equal(
    db.calls.filter((call) => call === "FIND_HISTORICAL_REVIEWS").length,
    1,
  );
});

test("welcome rewards do not require milestone history queries", async () => {
  const db = createDatabase();

  assert.equal(
    await hasRestrictedMilestoneHistory(db.tx, {
      ...reward,
      type: "WELCOME",
    }),
    false,
  );

  assert.deepEqual(db.calls, []);
});
