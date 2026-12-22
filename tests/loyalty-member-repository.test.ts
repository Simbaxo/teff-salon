import assert from "node:assert/strict";
import { test } from "node:test";

import type { Prisma } from "../src/generated/prisma/client";

import { loadLoyaltyMemberByCustomerId } from "../src/lib/loyalty/member-repository";

import type {
  LoyaltyMemberRecord,
  LoyaltyFailureReason,
} from "../src/lib/loyalty/types";

const now = new Date("2026-11-25T15:00:00.000Z");

const phone = "+573001234567";

const member: LoyaltyMemberRecord = {
  id: 1,
  customerId: 10,
  status: "ACTIVE",
  verifiedPhone: phone,
  phoneVerifiedAt: now,
  enrolledAt: now,
  enrollmentSource: null,
  enrollmentSourceConsentVersion: null,
  enrollmentSourceConsentAt: null,
  lastQualifyingVisitAt: null,
  termsAcceptedAt: now,
  termsVersion: "1.0",
  privacyPolicyAcceptedAt: now,
  privacyPolicyVersion: "1.0",
  whatsappConsent: false,
  whatsappConsentUpdatedAt: null,
  appointmentWhatsappPreferencePhone: null,
  appointmentWhatsappConsentAt: null,
  suspendedAt: null,
  suspensionReason: null,
  createdAt: now,
  updatedAt: now,
};

type MockMemberRecord = LoyaltyMemberRecord & {
  customer: {
    id: number;
    phone: string | null;
  };
};

const validRecord: MockMemberRecord = {
  ...member,
  customer: {
    id: 10,
    phone,
  },
};

function createMockTransaction(
  record: MockMemberRecord | null = validRecord,
  initialMemberId: number | null = record?.id ?? null,
) {
  const calls: string[] = [];
  const lockedMemberIds: number[] = [];

  const tx = {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const query = strings.join("?");

      assert.ok(query.includes("pg_advisory_xact_lock"));

      assert.ok(query.includes("teff-loyalty-member"));

      calls.push("LOCK_MEMBER");

      lockedMemberIds.push(values[0] as number);

      return [];
    },

    loyaltyMember: {
      findUnique: async (args: {
        where: {
          customerId?: number;
          id?: number;
        };
        select?: unknown;
        include?: unknown;
      }) => {
        if (args.select) {
          calls.push("FIND_MEMBER_ID");

          assert.equal(args.where.customerId, 10);

          return initialMemberId === null ? null : { id: initialMemberId };
        }

        calls.push("LOAD_MEMBER");

        assert.equal(args.where.id, initialMemberId);

        return record;
      },
    },
  } as unknown as Prisma.TransactionClient;

  return {
    tx,
    calls,
    lockedMemberIds,
  };
}

async function expectRejected(
  changes: Partial<MockMemberRecord>,
  reason: LoyaltyFailureReason,
) {
  const { tx } = createMockTransaction({
    ...validRecord,
    ...changes,
  });

  const result = await loadLoyaltyMemberByCustomerId(tx, 10, now);

  if (result.success) {
    throw new Error("Expected membership rejection.");
  }

  assert.equal(result.reason, reason);
}

test("loads an existing verified membership", async () => {
  const { tx } = createMockTransaction();

  const result = await loadLoyaltyMemberByCustomerId(tx, 10, now);

  if (!result.success) {
    throw new Error(result.reason);
  }

  assert.equal(result.data.customerId, 10);
  assert.equal(result.data.customerPhone, phone);
  assert.deepEqual(result.data.member, member);
});

test("acquires the member lock before loading protected data", async () => {
  const { tx, calls, lockedMemberIds } = createMockTransaction();

  await loadLoyaltyMemberByCustomerId(tx, 10, now);

  assert.deepEqual(calls, ["FIND_MEMBER_ID", "LOCK_MEMBER", "LOAD_MEMBER"]);

  assert.deepEqual(lockedMemberIds, [1]);
});

test("rejects missing memberships without acquiring a lock", async () => {
  const { tx, calls } = createMockTransaction(null);

  const result = await loadLoyaltyMemberByCustomerId(tx, 10, now);

  if (result.success) {
    throw new Error("Expected missing membership rejection.");
  }

  assert.equal(result.reason, "MEMBER_NOT_FOUND");

  assert.deepEqual(calls, ["FIND_MEMBER_ID"]);
});

test("rejects memberships missing after lock acquisition", async () => {
  const { tx } = createMockTransaction(null, 1);

  const result = await loadLoyaltyMemberByCustomerId(tx, 10, now);

  if (result.success) {
    throw new Error("Expected missing membership rejection.");
  }

  assert.equal(result.reason, "MEMBER_NOT_FOUND");
});

test("rejects invalid customer identifiers before querying", async () => {
  const { tx, calls } = createMockTransaction();

  for (const customerId of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    const result = await loadLoyaltyMemberByCustomerId(tx, customerId, now);

    assert.equal(result.success, false);
  }

  assert.deepEqual(calls, []);
});

test("rejects invalid operation timestamps", async () => {
  const { tx, calls } = createMockTransaction();

  const result = await loadLoyaltyMemberByCustomerId(
    tx,
    10,
    new Date("invalid"),
  );

  assert.equal(result.success, false);
  assert.deepEqual(calls, []);
});

test("rejects suspended memberships", async () => {
  await expectRejected({ status: "SUSPENDED" }, "MEMBER_SUSPENDED");
});

test("flags mismatched membership customer IDs", async () => {
  await expectRejected({ customerId: 20 }, "REQUIRES_OWNER_REVIEW");
});

test("flags mismatched related customer IDs", async () => {
  await expectRejected(
    {
      customer: {
        id: 20,
        phone,
      },
    },
    "REQUIRES_OWNER_REVIEW",
  );
});

test("rejects anonymous customers", async () => {
  await expectRejected(
    {
      customer: {
        id: 10,
        phone: null,
      },
    },
    "CUSTOMER_NOT_ELIGIBLE",
  );
});

test("flags invalid customer phone formats", async () => {
  await expectRejected(
    {
      customer: {
        id: 10,
        phone: "invalid",
      },
    },
    "REQUIRES_OWNER_REVIEW",
  );
});

test("flags noncanonical stored customer phone numbers", async () => {
  await expectRejected(
    {
      customer: {
        id: 10,
        phone: "3001234567",
      },
    },
    "REQUIRES_OWNER_REVIEW",
  );
});

test("requires a verified membership phone", async () => {
  await expectRejected({ verifiedPhone: null }, "PHONE_NOT_VERIFIED");
});

test("requires a verification timestamp", async () => {
  await expectRejected({ phoneVerifiedAt: null }, "PHONE_NOT_VERIFIED");
});

test("rejects future verification timestamps", async () => {
  await expectRejected(
    {
      phoneVerifiedAt: new Date("2027-01-01"),
    },
    "PHONE_NOT_VERIFIED",
  );
});

test("flags customer and membership phone mismatches", async () => {
  await expectRejected(
    {
      verifiedPhone: "+573009876543",
    },
    "REQUIRES_OWNER_REVIEW",
  );
});

test("flags noncanonical verified phone numbers", async () => {
  await expectRejected(
    {
      verifiedPhone: "3001234567",
    },
    "REQUIRES_OWNER_REVIEW",
  );
});

test("rejects future membership enrollment dates", async () => {
  await expectRejected(
    {
      enrolledAt: new Date("2027-01-01"),
    },
    "CUSTOMER_NOT_ELIGIBLE",
  );
});

test("requires program terms acceptance", async () => {
  await expectRejected({ termsAcceptedAt: null }, "CONSENT_REQUIRED");
});

test("requires a valid terms version", async () => {
  await expectRejected({ termsVersion: "" }, "CONSENT_REQUIRED");
});

test("requires privacy policy acceptance", async () => {
  await expectRejected({ privacyPolicyAcceptedAt: null }, "CONSENT_REQUIRED");
});

test("requires a privacy policy version", async () => {
  await expectRejected({ privacyPolicyVersion: null }, "CONSENT_REQUIRED");
});

test("rejects future consent timestamps", async () => {
  await expectRejected(
    {
      termsAcceptedAt: new Date("2027-01-01"),
    },
    "CONSENT_REQUIRED",
  );
});

test("does not require optional WhatsApp consent", async () => {
  const { tx } = createMockTransaction({
    ...validRecord,
    whatsappConsent: false,
  });

  const result = await loadLoyaltyMemberByCustomerId(tx, 10, now);

  assert.equal(result.success, true);
});

test("supports verified international phone numbers", async () => {
  const internationalPhone = "+12025550123";

  const { tx } = createMockTransaction({
    ...validRecord,
    verifiedPhone: internationalPhone,
    customer: {
      id: 10,
      phone: internationalPhone,
    },
  });

  const result = await loadLoyaltyMemberByCustomerId(tx, 10, now);

  assert.equal(result.success, true);
});

test("propagates membership locking failures", async () => {
  const { tx, calls } = createMockTransaction();

  const failingTx = {
    ...tx,
    $queryRaw: async () => {
      throw new Error("Simulated membership lock failure");
    },
  } as unknown as Prisma.TransactionClient;

  await assert.rejects(
    () => loadLoyaltyMemberByCustomerId(failingTx, 10, now),
    /Simulated membership lock failure/,
  );

  assert.deepEqual(calls, ["FIND_MEMBER_ID"]);
});

test("does not mutate the original membership record", async () => {
  const original = JSON.stringify(validRecord);

  const { tx } = createMockTransaction();

  await loadLoyaltyMemberByCustomerId(tx, 10, now);

  assert.equal(JSON.stringify(validRecord), original);
});
