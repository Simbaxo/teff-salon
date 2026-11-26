import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  Prisma,
  LoyaltyReward,
  LoyaltyRedemption,
  LoyaltyAuditLog,
} from "../src/generated/prisma/client";

import {
  loadRefundAwareLoyaltyPurchaseHistory,
  type LoyaltyRefundAwareHistoryInput,
} from "../src/lib/loyalty/refund-aware-purchase-history";

const enrolledAt = new Date("2026-11-10T15:00:00.000Z");
const redeemedAt = new Date("2026-11-20T15:00:00.000Z");
const reversedAt = new Date("2026-11-25T15:00:00.000Z");
const now = reversedAt;

const expiresAt = new Date("2026-12-10T15:00:00.000Z");

function createReward(changes: Partial<LoyaltyReward> = {}): LoyaltyReward {
  return {
    id: 100,
    memberId: 1,

    type: "WELCOME",
    status: "REDEEMED",

    discountPercent: 10,
    maximumDiscount: 20000,
    minimumPurchase: 60000,

    protectTechnicianCommissions: false,

    programVersion: 1,
    requiredStamps: 0,

    earnedAt: enrolledAt,
    issuedAt: enrolledAt,

    expiresAt,
    validityDays: 30,

    redeemedAt,
    expiredAt: null,
    revokedAt: null,

    reason: null,

    idempotencyKey: "loyalty-welcome:1",

    createdAt: enrolledAt,
    updatedAt: redeemedAt,

    ...changes,
  };
}

function createRedemption(
  changes: Partial<LoyaltyRedemption> = {},
): LoyaltyRedemption {
  return {
    id: 20,
    memberId: 1,
    rewardId: 100,
    saleId: 500,

    status: "REVERSED",
    redemptionDate: "2026-11-20",

    eligibleSubtotal: 100000,

    discountPercent: 10,
    maximumDiscount: 20000,
    minimumPurchase: 60000,

    discountAmount: 10000,
    finalEligibleAmount: 90000,

    protectedCommissionBaseAmount: 0,

    programVersion: 1,
    rewardExpiresAt: expiresAt,

    recordedByUserId: 7,
    redeemedAt,

    reversedAt,
    reversalReason: "Full refund",
    reviewReason: null,

    idempotencyKey: "loyalty-redemption:checkout:500",

    createdAt: redeemedAt,
    updatedAt: reversedAt,

    ...changes,
  };
}

function createAudit(changes: Partial<LoyaltyAuditLog> = {}): LoyaltyAuditLog {
  return {
    id: 1,
    programId: 1,
    memberId: 1,

    action: "REDEMPTION_REVERSED",
    actorUserId: 8,

    entityType: "LoyaltyRedemption",
    entityId: 20,

    description: "Redención reversada por reembolso total de la venta.",

    reason: "Full refund",

    previousState: {
      status: "COMPLETED",

      rewardId: 100,

      eligibleSubtotal: 100000,
      discountAmount: 10000,
      finalEligibleAmount: 90000,

      protectedCommissionBaseAmount: 0,

      redeemedAt: redeemedAt.toISOString(),
      reversedAt: null,
    },

    newState: {
      status: "REVERSED",

      correctedEligibleAmount: 0,
      fullyRefunded: true,

      reversedAt: reversedAt.toISOString(),

      rewardWithinValidity: true,
    },

    metadata: {
      saleId: 500,
      rewardId: 100,
      rewardType: "WELCOME",

      originalRecordedByUserId: 7,
      originalProgramVersion: 1,

      originalRewardExpiresAt: expiresAt.toISOString(),
    },

    programVersion: 1,

    idempotencyKey: "loyalty-audit:redemption-reversed:20",

    createdAt: reversedAt,

    ...changes,
  };
}

type CustomerReference = {
  customerId: number;
  customer: {
    name: string;
  };
};

type MockLineItem = {
  itemType: string;
  unitPrice: number;
  appointment: CustomerReference | null;
};

type MockSale = {
  id: number;

  saleAppointments: {
    appointment: CustomerReference;
  }[];

  lineItems: MockLineItem[];
};

function appointment(customerId = 10): CustomerReference {
  return {
    customerId,
    customer: {
      name: `Customer ${customerId}`,
    },
  };
}

function createLineItem(changes: Partial<MockLineItem> = {}): MockLineItem {
  return {
    itemType: "SERVICE",
    unitPrice: 100000,
    appointment: appointment(),

    ...changes,
  };
}

function createSale(changes: Partial<MockSale> = {}): MockSale {
  return {
    id: 500,

    saleAppointments: [
      {
        appointment: appointment(),
      },
    ],

    lineItems: [createLineItem()],

    ...changes,
  };
}

type MockOptions = {
  rewards?: LoyaltyReward[];
  redemptions?: LoyaltyRedemption[];
  audits?: LoyaltyAuditLog[];
  sales?: MockSale[];

  memberStatus?: "ACTIVE" | "SUSPENDED";
  memberCustomerId?: number;

  missingMember?: boolean;
  missingCustomer?: boolean;

  customerPhone?: string | null;

  failRead?: string;
};

function createMockTransaction(options: MockOptions = {}) {
  const calls: string[] = [];

  const rewards = structuredClone(options.rewards ?? [createReward()]);

  const redemptions = structuredClone(
    options.redemptions ?? [createRedemption()],
  );

  const audits = structuredClone(options.audits ?? [createAudit()]);

  const sales = structuredClone(options.sales ?? [createSale()]);

  const historyExclusions: number[] = [];

  function recordRead(name: string) {
    calls.push(name);

    if (options.failRead === name) {
      throw new Error(`Simulated read failure: ${name}`);
    }
  }

  const tx = {
    loyaltyReviewCase: {
      findMany: async () => [],
    },

    loyaltyMember: {
      findUnique: async (args: {
        where: {
          id: number;
        };
      }) => {
        recordRead("FIND_MEMBER");

        if (options.missingMember || args.where.id !== 1) {
          return null;
        }

        return {
          id: 1,

          customerId: options.memberCustomerId ?? 10,

          status: options.memberStatus ?? "ACTIVE",
        };
      },
    },

    loyaltyRedemption: {
      findUnique: async (args: {
        where: {
          saleId: number;
        };
      }) => {
        recordRead("FIND_REDEMPTION");

        return structuredClone(
          redemptions.find(
            (redemption) => redemption.saleId === args.where.saleId,
          ) ?? null,
        );
      },
    },

    loyaltyReward: {
      findUnique: async (args: {
        where: {
          id_memberId: {
            id: number;
            memberId: number;
          };
        };
      }) => {
        recordRead("FIND_REWARD");

        const identity = args.where.id_memberId;

        return structuredClone(
          rewards.find(
            (reward) =>
              reward.id === identity.id &&
              reward.memberId === identity.memberId,
          ) ?? null,
        );
      },
    },

    loyaltyAuditLog: {
      findUnique: async (args: {
        where: {
          idempotencyKey: string;
        };
      }) => {
        recordRead("FIND_AUDIT");

        return structuredClone(
          audits.find(
            (audit) => audit.idempotencyKey === args.where.idempotencyKey,
          ) ?? null,
        );
      },
    },

    customer: {
      findUnique: async (args: {
        where: {
          id: number;
        };
      }) => {
        recordRead("FIND_CUSTOMER");

        if (options.missingCustomer || args.where.id !== 10) {
          return null;
        }

        return {
          id: 10,

          phone:
            options.customerPhone === undefined
              ? "+573001234567"
              : options.customerPhone,
        };
      },
    },

    sale: {
      findMany: async (args: {
        where: {
          id?: {
            not: number;
          };

          OR: [
            {
              saleAppointments: {
                some: {
                  appointment: {
                    customerId: number;
                  };
                };
              };
            },
            {
              lineItems: {
                some: {
                  appointment: {
                    customerId: number;
                  };
                };
              };
            },
          ];
        };

        select: {
          lineItems: {
            where: {
              itemType: {
                in: string[];
              };

              unitPrice: {
                gt: number;
              };
            };
          };
        };
      }) => {
        recordRead("FIND_SALES");

        if (args.where.id?.not !== undefined) {
          historyExclusions.push(args.where.id.not);
        }

        const appointmentCustomerId =
          args.where.OR[0].saleAppointments.some.appointment.customerId;

        const lineItemCustomerId =
          args.where.OR[1].lineItems.some.appointment.customerId;

        const itemFilter = args.select.lineItems.where;

        return structuredClone(
          sales
            .filter(
              (sale) =>
                sale.id !== args.where.id?.not &&
                (sale.saleAppointments.some(
                  (link) =>
                    link.appointment.customerId === appointmentCustomerId,
                ) ||
                  sale.lineItems.some(
                    (item) =>
                      item.appointment?.customerId === lineItemCustomerId,
                  )),
            )
            .sort((a, b) => a.id - b.id)
            .map((sale) => ({
              id: sale.id,

              saleAppointments: sale.saleAppointments,

              lineItems: sale.lineItems
                .filter(
                  (item) =>
                    itemFilter.itemType.in.includes(item.itemType) &&
                    item.unitPrice > itemFilter.unitPrice.gt,
                )
                .map((item) => ({
                  appointment: item.appointment,
                })),
            })),
        );
      },
    },
  } as unknown as Prisma.TransactionClient;

  return {
    tx,
    calls,

    rewards,
    redemptions,
    audits,
    sales,

    historyExclusions,
  };
}

const validInput: LoyaltyRefundAwareHistoryInput = {
  memberId: 1,
  customerId: 10,
  refundedSaleId: 500,

  now,
};

function evaluate(
  tx: Prisma.TransactionClient,
  changes: Partial<LoyaltyRefundAwareHistoryInput> = {},
) {
  return loadRefundAwareLoyaltyPurchaseHistory(tx, {
    ...validInput,
    ...changes,
  });
}

// Successful remaining history evaluation.

test("recognizes remaining eligibility after a documented welcome reversal", async () => {
  const db = createMockTransaction();

  const result = await evaluate(db.tx);

  assert.equal(result.status, "ELIGIBLE_AFTER_REFUND");

  assert.equal(result.customerId, 10);
  assert.equal(result.memberId, 1);
  assert.equal(result.refundedSaleId, 500);

  assert.equal(result.reviewReason, null);

  assert.equal(result.purchaseHistory?.status, "NEW_CUSTOMER");
});

test("excludes only the explicitly evaluated refunded sale", async () => {
  const db = createMockTransaction();

  await evaluate(db.tx);

  assert.deepEqual(db.historyExclusions, [500]);
});

test("verifies full reversal evidence before excluding the original sale", async () => {
  const db = createMockTransaction();

  await evaluate(db.tx);

  assert.ok(db.calls.indexOf("FIND_AUDIT") < db.calls.indexOf("FIND_SALES"));

  assert.ok(db.calls.indexOf("FIND_REWARD") < db.calls.indexOf("FIND_SALES"));
});

test("allows evaluation immediately before original reward expiration", async () => {
  const db = createMockTransaction();

  const result = await evaluate(db.tx, {
    now: new Date(expiresAt.getTime() - 1),
  });

  assert.equal(result.status, "ELIGIBLE_AFTER_REFUND");
});

test("ignores unrelated purchases belonging to another customer", async () => {
  const db = createMockTransaction({
    sales: [
      createSale(),

      createSale({
        id: 501,

        saleAppointments: [
          {
            appointment: appointment(20),
          },
        ],

        lineItems: [
          createLineItem({
            appointment: appointment(20),
          }),
        ],
      }),
    ],
  });

  const result = await evaluate(db.tx);

  assert.equal(result.status, "ELIGIBLE_AFTER_REFUND");
});

// Remaining purchase history safeguards.

test("another completed purchase prevents welcome eligibility", async () => {
  const db = createMockTransaction({
    sales: [createSale(), createSale({ id: 501 })],
  });

  const result = await evaluate(db.tx);

  assert.equal(result.status, "EXISTING_CUSTOMER");

  assert.equal(result.reviewReason, "OTHER_COMPLETED_PURCHASE_EXISTS");

  assert.equal(result.purchaseHistory?.previousSaleId, 501);
});

test("earlier completed purchases prevent welcome eligibility", async () => {
  const db = createMockTransaction({
    sales: [createSale({ id: 100 }), createSale()],
  });

  const result = await evaluate(db.tx);

  assert.equal(result.status, "EXISTING_CUSTOMER");

  assert.equal(result.purchaseHistory?.previousSaleId, 100);
});

test("purchases below the stamp minimum still establish customer history", async () => {
  const db = createMockTransaction({
    sales: [
      createSale(),

      createSale({
        id: 501,

        lineItems: [
          createLineItem({
            unitPrice: 35000,
          }),
        ],
      }),
    ],
  });

  const result = await evaluate(db.tx);

  assert.equal(result.status, "EXISTING_CUSTOMER");
});

test("additional positive add-on purchases prevent welcome eligibility", async () => {
  const db = createMockTransaction({
    sales: [
      createSale(),

      createSale({
        id: 501,

        lineItems: [
          createLineItem({
            itemType: "ADDON",
            unitPrice: 10000,
          }),
        ],
      }),
    ],
  });

  const result = await evaluate(db.tx);

  assert.equal(result.status, "EXISTING_CUSTOMER");
});

test("ambiguous remaining shared purchases require OWNER review", async () => {
  const db = createMockTransaction({
    sales: [
      createSale(),

      createSale({
        id: 501,

        saleAppointments: [
          { appointment: appointment(10) },
          { appointment: appointment(20) },
        ],

        lineItems: [
          createLineItem({
            appointment: null,
          }),
        ],
      }),
    ],
  });

  const result = await evaluate(db.tx);

  assert.equal(result.status, "REQUIRES_OWNER_REVIEW");

  assert.equal(
    result.reviewReason,
    "REMAINING_PURCHASE_HISTORY_REQUIRES_REVIEW",
  );

  assert.equal(result.purchaseHistory?.ambiguousSaleId, 501);
});

test("legacy purchases without eligible line items require review", async () => {
  const db = createMockTransaction({
    sales: [
      createSale(),

      createSale({
        id: 501,
        lineItems: [],
      }),
    ],
  });

  const result = await evaluate(db.tx);

  assert.equal(result.status, "REQUIRES_OWNER_REVIEW");

  assert.equal(
    result.reviewReason,
    "REMAINING_PURCHASE_HISTORY_REQUIRES_REVIEW",
  );
});

test("does not automatically exclude additional previously reversed sales", async () => {
  const db = createMockTransaction({
    sales: [createSale(), createSale({ id: 501 })],

    redemptions: [
      createRedemption(),

      createRedemption({
        id: 21,
        saleId: 501,
        idempotencyKey: "loyalty-redemption:checkout:501",
      }),
    ],
  });

  const result = await evaluate(db.tx);

  assert.equal(result.status, "EXISTING_CUSTOMER");

  assert.deepEqual(db.historyExclusions, [500]);
});

// Full refund evidence requirements.

test("missing redemption evidence prevents sale exclusion", async () => {
  const db = createMockTransaction({
    redemptions: [],
  });

  const result = await evaluate(db.tx);

  assert.equal(result.status, "REQUIRES_OWNER_REVIEW");

  assert.equal(result.reviewReason, "FULL_REFUND_EVIDENCE_REQUIRED");

  assert.equal(db.historyExclusions.length, 0);
  assert.ok(!db.calls.includes("FIND_SALES"));
});

test("completed redemptions cannot establish a full refund", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        status: "COMPLETED",
        reversedAt: null,
        reversalReason: null,
      }),
    ],
  });

  const result = await evaluate(db.tx);

  assert.equal(result.reviewReason, "FULL_REFUND_EVIDENCE_REQUIRED");

  assert.ok(!db.calls.includes("FIND_SALES"));
});

test("missing reversal audits prevent sale exclusion", async () => {
  const db = createMockTransaction({
    audits: [],
  });

  const result = await evaluate(db.tx);

  assert.equal(result.reviewReason, "FULL_REFUND_AUDIT_NOT_FOUND");

  assert.equal(db.historyExclusions.length, 0);
});

test("partial refund evidence prevents sale exclusion", async () => {
  const db = createMockTransaction({
    audits: [
      createAudit({
        newState: {
          status: "REVERSED",

          fullyRefunded: false,
          correctedEligibleAmount: 50000,

          reversedAt: reversedAt.toISOString(),
        },
      }),
    ],
  });

  const result = await evaluate(db.tx);

  assert.equal(result.reviewReason, "FULL_REFUND_EVIDENCE_INVALID");

  assert.ok(!db.calls.includes("FIND_SALES"));
});

test("foreign membership redemption evidence cannot grant eligibility", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        memberId: 2,
      }),
    ],
  });

  const result = await evaluate(db.tx);

  assert.equal(result.reviewReason, "FULL_REFUND_EVIDENCE_REQUIRED");

  assert.ok(!db.calls.includes("FIND_SALES"));
});

test("review-required redemptions cannot establish welcome eligibility", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        status: "REQUIRES_REVIEW",

        reversedAt: null,
        reversalReason: null,

        reviewReason: "Partial refund",
      }),
    ],
  });

  const result = await evaluate(db.tx);

  assert.equal(result.reviewReason, "REFUND_REDEMPTION_REQUIRES_REVIEW");

  assert.ok(!db.calls.includes("FIND_SALES"));
});

// Membership ownership.

test("rejects missing membership records", async () => {
  const db = createMockTransaction({
    missingMember: true,
  });

  await assert.rejects(
    () => evaluate(db.tx),
    /LOYALTY_REFUND_HISTORY_MEMBER_MISMATCH/,
  );
});

test("rejects mismatched customer ownership", async () => {
  const db = createMockTransaction({
    memberCustomerId: 20,
  });

  await assert.rejects(
    () => evaluate(db.tx),
    /LOYALTY_REFUND_HISTORY_MEMBER_MISMATCH/,
  );

  assert.ok(!db.calls.includes("FIND_REDEMPTION"));
});

test("suspended memberships require OWNER review", async () => {
  const db = createMockTransaction({
    memberStatus: "SUSPENDED",
  });

  const result = await evaluate(db.tx);

  assert.equal(result.reviewReason, "MEMBER_NOT_ACTIVE");

  assert.ok(!db.calls.includes("FIND_REDEMPTION"));
});

test("anonymous customers cannot establish welcome eligibility", async () => {
  const db = createMockTransaction({
    customerPhone: null,
  });

  const result = await evaluate(db.tx);

  assert.equal(
    result.reviewReason,
    "REMAINING_PURCHASE_HISTORY_REQUIRES_REVIEW",
  );
});

test("rejects missing underlying customer records", async () => {
  const db = createMockTransaction({
    missingCustomer: true,
  });

  await assert.rejects(() => evaluate(db.tx), /LOYALTY_CUSTOMER_NOT_FOUND/);
});

// Original reward integrity.

test("rejects missing original welcome rewards", async () => {
  const db = createMockTransaction({
    rewards: [],
  });

  await assert.rejects(
    () => evaluate(db.tx),
    /LOYALTY_REFUND_HISTORY_REWARD_MISMATCH/,
  );
});

test("rejects original rewards belonging to another member", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        memberId: 2,
      }),
    ],
  });

  await assert.rejects(
    () => evaluate(db.tx),
    /LOYALTY_REFUND_HISTORY_REWARD_MISMATCH/,
  );
});

test("milestone rewards cannot establish welcome restoration eligibility", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        type: "VISIT_MILESTONE",
        requiredStamps: 5,
        protectTechnicianCommissions: true,
      }),
    ],
  });

  const result = await evaluate(db.tx);

  assert.equal(
    result.reviewReason,
    "REFUNDED_REWARD_IS_NOT_VALID_WELCOME_REWARD",
  );

  assert.ok(!db.calls.includes("FIND_SALES"));
});

test("welcome rewards must not require stamps", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        requiredStamps: 5,
      }),
    ],
  });

  const result = await evaluate(db.tx);

  assert.equal(
    result.reviewReason,
    "REFUNDED_REWARD_IS_NOT_VALID_WELCOME_REWARD",
  );
});

test("welcome rewards must preserve shared commission treatment", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        protectTechnicianCommissions: true,
      }),
    ],
  });

  const result = await evaluate(db.tx);

  assert.equal(
    result.reviewReason,
    "REFUNDED_REWARD_IS_NOT_VALID_WELCOME_REWARD",
  );
});

test("expired welcome rewards cannot establish restoration eligibility", async () => {
  const db = createMockTransaction();

  const result = await evaluate(db.tx, {
    now: new Date("2026-12-11T15:00:00.000Z"),
  });

  assert.equal(result.reviewReason, "ORIGINAL_WELCOME_REWARD_EXPIRED");

  assert.ok(!db.calls.includes("FIND_SALES"));
});

test("rejects restoration eligibility at the exact expiration boundary", async () => {
  const db = createMockTransaction();

  const result = await evaluate(db.tx, {
    now: expiresAt,
  });

  assert.equal(result.reviewReason, "ORIGINAL_WELCOME_REWARD_EXPIRED");
});

test("rejects invalid original reward expiration timestamps", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        expiresAt: new Date("invalid"),
      }),
    ],
  });

  await assert.rejects(
    () => evaluate(db.tx),
    /LOYALTY_INVALID_REFUND_HISTORY_REWARD_EXPIRATION/,
  );
});

// Input validation.

test("rejects invalid identifiers before querying", async () => {
  const db = createMockTransaction();

  for (const changes of [
    { memberId: 0 },
    { customerId: -1 },
    { refundedSaleId: 1.5 },
    { refundedSaleId: 2_147_483_648 },
  ]) {
    await assert.rejects(
      () => evaluate(db.tx, changes),
      /LOYALTY_INVALID_REFUND_HISTORY_IDENTITY/,
    );
  }

  assert.equal(db.calls.length, 0);
});

test("rejects invalid timestamps before querying", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      evaluate(db.tx, {
        now: new Date("invalid"),
      }),
    /LOYALTY_INVALID_REFUND_HISTORY_TIMESTAMP/,
  );

  assert.equal(db.calls.length, 0);
});

// Failure propagation and read-only behavior.

test("propagates all required database read failures", async () => {
  for (const name of [
    "FIND_MEMBER",
    "FIND_REDEMPTION",
    "FIND_AUDIT",
    "FIND_REWARD",
    "FIND_CUSTOMER",
    "FIND_SALES",
  ]) {
    const db = createMockTransaction({
      failRead: name,
    });

    await assert.rejects(
      () => evaluate(db.tx),
      new RegExp(`Simulated read failure: ${name}`),
    );
  }
});

test("does not restore or otherwise modify the original reward", async () => {
  const db = createMockTransaction();

  const before = structuredClone(db.rewards);

  await evaluate(db.tx);

  assert.deepEqual(db.rewards, before);
  assert.equal(db.rewards[0].status, "REDEEMED");
});

test("does not modify sale, redemption or audit history", async () => {
  const db = createMockTransaction();

  const before = structuredClone({
    sales: db.sales,
    redemptions: db.redemptions,
    audits: db.audits,
  });

  await evaluate(db.tx);

  assert.deepEqual(
    {
      sales: db.sales,
      redemptions: db.redemptions,
      audits: db.audits,
    },
    before,
  );
});

test("repeated eligibility evaluations return identical results", async () => {
  const db = createMockTransaction();

  const first = await evaluate(db.tx);
  const second = await evaluate(db.tx);

  assert.deepEqual(first, second);
});

test("does not mutate the supplied eligibility input", async () => {
  const db = createMockTransaction();

  const input = structuredClone(validInput);
  const before = structuredClone(input);

  await loadRefundAwareLoyaltyPurchaseHistory(db.tx, input);

  assert.deepEqual(input, before);
});
