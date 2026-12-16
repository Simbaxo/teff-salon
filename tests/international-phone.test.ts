import assert from "node:assert/strict";
import { test } from "node:test";
import {
  normalizeInternationalPhone,
  parseInternationalPhone,
  PHONE_COUNTRIES,
} from "../src/lib/international-phone";

test("normalizes a Colombian mobile number", () => {
  assert.equal(
    normalizeInternationalPhone("3001234567", "CO"),
    "+573001234567",
  );
});

test("recognizes a US international number", () => {
  const phone = parseInternationalPhone("+12025550123", "CO");

  assert.equal(phone?.country, "US");
  assert.equal(phone?.isValid, true);
  assert.equal(phone?.internationalNumber, "+12025550123");
});

test("recognizes the international 00 dialing prefix", () => {
  assert.equal(
    normalizeInternationalPhone("0012025550123", "CO"),
    "+12025550123",
  );
});

test("rejects incomplete and invalid phone numbers", () => {
  assert.equal(normalizeInternationalPhone("123", "CO"), null);
  assert.equal(normalizeInternationalPhone("", "CO"), null);
  assert.equal(normalizeInternationalPhone("invalid phone", "CO"), null);
});

test("booking validation matches existing normalization", () => {
  const numbers = [
    "3001234567",
    "+573001234567",
    "+12025550123",
    "+442079460958",
    "0012025550123",
    "123",
    "",
  ];

  for (const number of numbers) {
    const parsed = parseInternationalPhone(number, "CO");

    const bookingNumber = parsed?.isValid ? parsed.internationalNumber : null;

    assert.equal(bookingNumber, normalizeInternationalPhone(number, "CO"));
  }
});

test("preserves Colombia as the first country in the picker", () => {
  assert.equal(PHONE_COUNTRIES[0]?.country, "CO");
  assert.equal(PHONE_COUNTRIES[0]?.callingCode, "+57");
  assert.ok(PHONE_COUNTRIES.some((country) => country.country === "US"));
  assert.ok(PHONE_COUNTRIES.some((country) => country.country === "GB"));
});
