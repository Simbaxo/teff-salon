import assert from "node:assert/strict";
import { test, before, after } from "node:test";

import {
  createLoyaltyWalletIdentityFingerprint,
  matchesLoyaltyWalletIdentityFingerprint,
} from "../src/lib/loyalty/wallet-identity";

import {
  generateLoyaltyWalletPassId,
  isValidLoyaltyWalletPassId,
  deriveAppleWalletAuthenticationToken,
  hashAppleWalletAuthenticationToken,
  verifyAppleWalletAuthenticationToken,
} from "../src/lib/loyalty/wallet-security";

const IDENTITY_SECRET = "TEFF_LOYALTY_WALLET_IDENTITY_SECRET";
const APPLE_SECRET = "TEFF_LOYALTY_APPLE_WALLET_TOKEN_SECRET";

const originalIdentitySecret = process.env[IDENTITY_SECRET];
const originalAppleSecret = process.env[APPLE_SECRET];

// Synthetic identity and test-only credentials.
const identity = {
  memberId: 101,
  customerId: 201,
  verifiedPhone: "+573001234567",
};

function restoreEnvironmentVariable(key: string, value: string | undefined) {
  if (value === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = value;
  }
}

before(() => {
  process.env[IDENTITY_SECRET] = "11".repeat(32);
  process.env[APPLE_SECRET] = "22".repeat(32);
});

after(() => {
  restoreEnvironmentVariable(IDENTITY_SECRET, originalIdentitySecret);

  restoreEnvironmentVariable(APPLE_SECRET, originalAppleSecret);
});

test("the same verified identity produces the same fingerprint", () => {
  const first = createLoyaltyWalletIdentityFingerprint(identity);
  const second = createLoyaltyWalletIdentityFingerprint(identity);

  assert.match(first, /^[a-f0-9]{64}$/);
  assert.equal(first, second);

  assert.equal(matchesLoyaltyWalletIdentityFingerprint(first, second), true);

  assert.equal(first.includes(identity.verifiedPhone), false);
});

test("changing any identity component changes the fingerprint", () => {
  const original = createLoyaltyWalletIdentityFingerprint(identity);

  const alternatives = [
    { ...identity, memberId: 102 },
    { ...identity, customerId: 202 },
    { ...identity, verifiedPhone: "+573001234568" },
  ];

  for (const alternative of alternatives) {
    const fingerprint = createLoyaltyWalletIdentityFingerprint(alternative);

    assert.notEqual(original, fingerprint);

    assert.equal(
      matchesLoyaltyWalletIdentityFingerprint(original, fingerprint),
      false,
    );
  }
});

test("invalid membership and customer identifiers are rejected", () => {
  for (const invalidId of [0, -1, 1.5, NaN, 2_147_483_648]) {
    assert.throws(
      () =>
        createLoyaltyWalletIdentityFingerprint({
          ...identity,
          memberId: invalidId,
        }),
      /LOYALTY_WALLET_INVALID_IDENTITY/,
    );

    assert.throws(
      () =>
        createLoyaltyWalletIdentityFingerprint({
          ...identity,
          customerId: invalidId,
        }),
      /LOYALTY_WALLET_INVALID_IDENTITY/,
    );
  }
});

test("invalid or noncanonical verified phone numbers are rejected", () => {
  for (const verifiedPhone of [
    "",
    "invalid-phone",
    "3001234567",
    "+57 300 123 4567",
  ]) {
    assert.throws(
      () =>
        createLoyaltyWalletIdentityFingerprint({
          ...identity,
          verifiedPhone,
        }),
      /LOYALTY_WALLET_INVALID_VERIFIED_PHONE/,
    );
  }
});

test("malformed identity fingerprints never match", () => {
  const valid = createLoyaltyWalletIdentityFingerprint(identity);

  for (const malformed of [
    null,
    undefined,
    "",
    123,
    "a".repeat(63),
    "g".repeat(64),
  ]) {
    assert.equal(
      matchesLoyaltyWalletIdentityFingerprint(malformed, valid),
      false,
    );

    assert.equal(
      matchesLoyaltyWalletIdentityFingerprint(valid, malformed),
      false,
    );
  }
});

test("missing or invalid identity secrets fail closed", () => {
  const previous = process.env[IDENTITY_SECRET];

  try {
    delete process.env[IDENTITY_SECRET];

    assert.throws(
      () => createLoyaltyWalletIdentityFingerprint(identity),
      /LOYALTY_WALLET_IDENTITY_SECRET_NOT_CONFIGURED/,
    );

    process.env[IDENTITY_SECRET] = "invalid-secret";

    assert.throws(
      () => createLoyaltyWalletIdentityFingerprint(identity),
      /LOYALTY_WALLET_IDENTITY_SECRET_NOT_CONFIGURED/,
    );
  } finally {
    restoreEnvironmentVariable(IDENTITY_SECRET, previous);
  }
});

test("generated Wallet pass identifiers are valid and distinct", () => {
  const first = generateLoyaltyWalletPassId();
  const second = generateLoyaltyWalletPassId();

  assert.equal(isValidLoyaltyWalletPassId(first), true);
  assert.equal(isValidLoyaltyWalletPassId(second), true);
  assert.notEqual(first, second);

  for (const invalid of [null, undefined, "", "101", "invalid"]) {
    assert.equal(isValidLoyaltyWalletPassId(invalid), false);
  }
});

test("Apple authentication tokens are deterministic per pass version", () => {
  const passId = generateLoyaltyWalletPassId();

  const first = deriveAppleWalletAuthenticationToken(passId, 1);
  const second = deriveAppleWalletAuthenticationToken(passId, 1);

  assert.match(first, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(first, second);
});

test("different pass identifiers or versions produce different Apple tokens", () => {
  const firstPassId = generateLoyaltyWalletPassId();
  const secondPassId = generateLoyaltyWalletPassId();

  const original = deriveAppleWalletAuthenticationToken(firstPassId, 1);

  assert.notEqual(
    original,
    deriveAppleWalletAuthenticationToken(secondPassId, 1),
  );

  assert.notEqual(
    original,
    deriveAppleWalletAuthenticationToken(firstPassId, 2),
  );
});

test("Apple token verification accepts only the correct token", () => {
  const passId = generateLoyaltyWalletPassId();

  const token = deriveAppleWalletAuthenticationToken(passId, 1);
  const hash = hashAppleWalletAuthenticationToken(token);

  assert.match(hash, /^[a-f0-9]{64}$/);
  assert.notEqual(token, hash);

  assert.equal(verifyAppleWalletAuthenticationToken(token, hash), true);

  assert.equal(
    verifyAppleWalletAuthenticationToken(
      deriveAppleWalletAuthenticationToken(passId, 2),
      hash,
    ),
    false,
  );

  assert.equal(
    verifyAppleWalletAuthenticationToken(
      deriveAppleWalletAuthenticationToken(generateLoyaltyWalletPassId(), 1),
      hash,
    ),
    false,
  );
});

test("malformed Apple tokens and hashes are rejected", () => {
  const passId = generateLoyaltyWalletPassId();
  const token = deriveAppleWalletAuthenticationToken(passId, 1);
  const hash = hashAppleWalletAuthenticationToken(token);

  for (const invalidToken of [null, undefined, "", "invalid", 123]) {
    assert.equal(
      verifyAppleWalletAuthenticationToken(invalidToken, hash),
      false,
    );
  }

  for (const invalidHash of [null, "", "a".repeat(63), "g".repeat(64)]) {
    assert.equal(
      verifyAppleWalletAuthenticationToken(token, invalidHash),
      false,
    );
  }

  assert.throws(
    () => hashAppleWalletAuthenticationToken("invalid"),
    /LOYALTY_WALLET_INVALID_AUTH_TOKEN/,
  );
});

test("invalid Apple pass identifiers and token versions are rejected", () => {
  assert.throws(
    () => deriveAppleWalletAuthenticationToken("invalid", 1),
    /LOYALTY_WALLET_INVALID_PASS_ID/,
  );

  const passId = generateLoyaltyWalletPassId();

  for (const version of [0, -1, 1.5, NaN, 2_147_483_648]) {
    assert.throws(
      () => deriveAppleWalletAuthenticationToken(passId, version),
      /LOYALTY_WALLET_INVALID_TOKEN_VERSION/,
    );
  }
});

test("missing or invalid Apple authentication secrets fail closed", () => {
  const previous = process.env[APPLE_SECRET];
  const passId = generateLoyaltyWalletPassId();

  try {
    delete process.env[APPLE_SECRET];

    assert.throws(
      () => deriveAppleWalletAuthenticationToken(passId, 1),
      /LOYALTY_WALLET_TOKEN_SECRET_NOT_CONFIGURED/,
    );

    process.env[APPLE_SECRET] = "invalid-secret";

    assert.throws(
      () => deriveAppleWalletAuthenticationToken(passId, 1),
      /LOYALTY_WALLET_TOKEN_SECRET_NOT_CONFIGURED/,
    );
  } finally {
    restoreEnvironmentVariable(APPLE_SECRET, previous);
  }
});
