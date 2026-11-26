import assert from "node:assert/strict";
import { test } from "node:test";

import type { Prisma } from "../src/generated/prisma/client";

import {
  normalizeLoyaltyPhone,
  normalizeLoyaltyPhoneLockIds,
  lockLoyaltyPhoneIdentity,
  lockLoyaltyPhoneIdentities,
} from "../src/lib/loyalty/identity-lock";

const colombianPhone = "+573001234567";

function createMockTransaction() {
  const lockedPhones: string[] = [];

  const tx = {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const query = strings.join("?");

      assert.ok(query.includes("pg_advisory_xact_lock"));

      assert.ok(query.includes("teff-loyalty-phone"));

      assert.equal(typeof values[0], "string");

      lockedPhones.push(values[0] as string);

      return [];
    },
  } as unknown as Prisma.TransactionClient;

  return {
    tx,
    lockedPhones,
  };
}

test("normalizes local Colombian mobile numbers", () => {
  assert.equal(normalizeLoyaltyPhone("3001234567"), colombianPhone);
});

test("normalizes Colombian numbers with country code", () => {
  assert.equal(normalizeLoyaltyPhone("573001234567"), colombianPhone);
});

test("preserves normalized Colombian phone numbers", () => {
  assert.equal(normalizeLoyaltyPhone(colombianPhone), colombianPhone);
});

test("normalizes phone numbers containing spaces", () => {
  assert.equal(normalizeLoyaltyPhone("+57 300 123 4567"), colombianPhone);
});

test("normalizes formatted phone numbers", () => {
  assert.equal(normalizeLoyaltyPhone("(300) 123-4567"), colombianPhone);
});

test("supports international customer phone numbers", () => {
  assert.equal(normalizeLoyaltyPhone("+1 202 555 0123"), "+12025550123");
});

test("supports international phone numbers with parentheses", () => {
  assert.equal(normalizeLoyaltyPhone("+1 (202) 555-0123"), "+12025550123");
});

test("rejects empty phone numbers", () => {
  assert.equal(normalizeLoyaltyPhone(""), null);

  assert.equal(normalizeLoyaltyPhone("   "), null);
});

test("rejects phone numbers containing letters", () => {
  assert.equal(normalizeLoyaltyPhone("abc3001234567"), null);
});

test("rejects phone extensions", () => {
  assert.equal(normalizeLoyaltyPhone("+12025550123 ext 5"), null);
});

test("rejects unsupported phone characters", () => {
  assert.equal(normalizeLoyaltyPhone("300/1234567"), null);
});

test("rejects invalid plus sign placement", () => {
  assert.equal(normalizeLoyaltyPhone("300+1234567"), null);
});

test("rejects multiple plus signs", () => {
  assert.equal(normalizeLoyaltyPhone("++573001234567"), null);
});

test("rejects invalid international prefixes", () => {
  assert.equal(normalizeLoyaltyPhone("+0123456789"), null);
});

test("rejects numbers that are too short", () => {
  assert.equal(normalizeLoyaltyPhone("+1234567"), null);
});

test("rejects numbers exceeding international length limits", () => {
  assert.equal(normalizeLoyaltyPhone("+1234567890123456"), null);
});

test("rejects excessively long formatted inputs", () => {
  assert.equal(normalizeLoyaltyPhone("300" + " ".repeat(60) + "1234567"), null);
});

test("deduplicates different representations of the same phone", () => {
  assert.deepEqual(
    normalizeLoyaltyPhoneLockIds([
      "3001234567",
      "+57 300 123 4567",
      "573001234567",
    ]),
    [colombianPhone],
  );
});

test("sorts multiple phone identities deterministically", () => {
  assert.deepEqual(
    normalizeLoyaltyPhoneLockIds(["+573001234567", "+12025550123"]),
    ["+12025550123", "+573001234567"],
  );
});

test("supports an empty phone lock collection", () => {
  assert.deepEqual(normalizeLoyaltyPhoneLockIds([]), []);
});

test("does not mutate the original phone collection", () => {
  const phones = ["3001234567", "+12025550123"];

  normalizeLoyaltyPhoneLockIds(phones);

  assert.deepEqual(phones, ["3001234567", "+12025550123"]);
});

test("rejects invalid identities in lock collections", () => {
  assert.throws(
    () => normalizeLoyaltyPhoneLockIds([colombianPhone, "invalid"]),
    /LOYALTY_INVALID_PHONE_IDENTITY/,
  );
});

test("acquires a lock using the normalized phone number", async () => {
  const { tx, lockedPhones } = createMockTransaction();

  const result = await lockLoyaltyPhoneIdentity(tx, "3001234567");

  assert.equal(result, colombianPhone);

  assert.deepEqual(lockedPhones, [colombianPhone]);
});

test("acquires multiple locks in deterministic order", async () => {
  const { tx, lockedPhones } = createMockTransaction();

  await lockLoyaltyPhoneIdentities(tx, [
    colombianPhone,
    "+12025550123",
    "3001234567",
  ]);

  assert.deepEqual(lockedPhones, ["+12025550123", colombianPhone]);
});

test("rejects invalid phones without executing database queries", async () => {
  const { tx, lockedPhones } = createMockTransaction();

  await assert.rejects(
    () => lockLoyaltyPhoneIdentity(tx, "invalid"),
    /LOYALTY_INVALID_PHONE_IDENTITY/,
  );

  assert.deepEqual(lockedPhones, []);
});

test("validates all phone identities before acquiring locks", async () => {
  const { tx, lockedPhones } = createMockTransaction();

  await assert.rejects(
    () => lockLoyaltyPhoneIdentities(tx, [colombianPhone, "invalid"]),
    /LOYALTY_INVALID_PHONE_IDENTITY/,
  );

  assert.deepEqual(lockedPhones, []);
});

test("propagates database locking failures", async () => {
  const tx = {
    $queryRaw: async () => {
      throw new Error("Simulated identity lock failure");
    },
  } as unknown as Prisma.TransactionClient;

  await assert.rejects(
    () => lockLoyaltyPhoneIdentity(tx, colombianPhone),
    /Simulated identity lock failure/,
  );
});
