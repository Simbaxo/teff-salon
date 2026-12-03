import {
  parsePhoneNumberFromString,
  getCountries,
  getCountryCallingCode,
  type CountryCode,
} from "libphonenumber-js/max";

export const DEFAULT_PHONE_COUNTRY: CountryCode = "CO";

const PRIORITY_COUNTRIES: CountryCode[] = [
  "CO",
  "US",
  "CA",
  "MX",
  "ES",
  "VE",
  "BR",
  "AR",
  "PE",
  "CL",
  "GB",
];

// Display country names in Spanish for salon staff.
const countryNames = new Intl.DisplayNames(["es"], {
  type: "region",
});

export const PHONE_COUNTRIES = getCountries()
  .map((country) => ({
    country,
    name: countryNames.of(country) ?? country,
    callingCode: `+${getCountryCallingCode(country)}`,
  }))
  .sort((a, b) => {
    const priorityA = PRIORITY_COUNTRIES.indexOf(a.country);
    const priorityB = PRIORITY_COUNTRIES.indexOf(b.country);

    if (priorityA !== -1 && priorityB !== -1) {
      return priorityA - priorityB;
    }

    if (priorityA !== -1) return -1;
    if (priorityB !== -1) return 1;

    return a.name.localeCompare(b.name, "es");
  });

// Convert an ISO country code into its flag emoji.
export function getCountryFlag(country: CountryCode): string {
  return String.fromCodePoint(
    ...country
      .toUpperCase()
      .split("")
      .map((character) => 127397 + character.charCodeAt(0)),
  );
}

// Parse local numbers and explicitly entered international numbers.
export function parseInternationalPhone(
  input: string,
  defaultCountry: CountryCode = DEFAULT_PHONE_COUNTRY,
) {
  const trimmed = input.trim();

  const prepared = trimmed.startsWith("00") ? `+${trimmed.slice(2)}` : trimmed;

  const phone = parsePhoneNumberFromString(prepared, {
    defaultCountry,
    extract: false,
  });

  if (!phone) return null;

  return {
    country: phone.country ?? null,
    callingCode: `+${phone.countryCallingCode}`,
    nationalNumber: phone.nationalNumber,
    internationalNumber: phone.number,
    formattedNumber: phone.formatInternational(),
    isPossible: phone.isPossible(),
    isValid: phone.isValid(),
  };
}

// Only return a normalized number when validation succeeds.
export function normalizeInternationalPhone(
  input: string,
  defaultCountry: CountryCode = DEFAULT_PHONE_COUNTRY,
): string | null {
  const phone = parseInternationalPhone(input, defaultCountry);

  return phone?.isValid ? phone.internationalNumber : null;
}
