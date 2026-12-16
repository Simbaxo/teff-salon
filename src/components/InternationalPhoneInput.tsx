"use client";

import { useMemo, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { getCountryCallingCode, type CountryCode } from "libphonenumber-js/max";
import {
  DEFAULT_PHONE_COUNTRY,
  PHONE_COUNTRIES,
  getCountryFlag,
  parseInternationalPhone,
} from "@/lib/international-phone";

type Props = {
  id: string;
  value: string;
  country: CountryCode;
  onChange: (value: string, country: CountryCode) => void;
  onCountryChange: (country: CountryCode) => void;
  language?: "es" | "en";
  disabled?: boolean;
};

export default function InternationalPhoneInput({
  id,
  value,
  country = DEFAULT_PHONE_COUNTRY,
  onChange,
  onCountryChange,
  language = "es",
  disabled = false,
}: Props) {
  const [countryPickerOpen, setCountryPickerOpen] = useState(false);

  const [search, setSearch] = useState("");

  const isSpanish = language === "es";

  const countryNames = useMemo(
    () =>
      new Intl.DisplayNames([language], {
        type: "region",
      }),
    [language],
  );

  const countries = useMemo(
    () =>
      countryPickerOpen
        ? PHONE_COUNTRIES.map((item) => ({
            ...item,
            displayName: countryNames.of(item.country) ?? item.name,
          }))
        : [],
    [countryNames, countryPickerOpen],
  );

  const selectedCountryName = countryNames.of(country) ?? country;

  const callingCode = `+${getCountryCallingCode(country)}`;

  const parsed = useMemo(
    () => parseInternationalPhone(value, country),
    [value, country],
  );

  const normalizedSearch = search
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

  const filteredCountries = useMemo(
    () =>
      normalizedSearch
        ? countries.filter((item) =>
            `${item.displayName} ${item.country} ${item.callingCode}`
              .normalize("NFD")
              .replace(/[\u0300-\u036f]/g, "")
              .toLowerCase()
              .includes(normalizedSearch),
          )
        : countries,
    [countries, normalizedSearch],
  );

  function updatePhone(next: string) {
    if (disabled) return;

    // Detect explicitly entered international numbers.
    const trimmed = next.trim();

    if (trimmed.startsWith("+") || trimmed.startsWith("00")) {
      const detected = parseInternationalPhone(trimmed, country);

      if (detected?.country && detected.isValid) {
        onCountryChange(detected.country);
        onChange(detected.nationalNumber, detected.country);
        return;
      }
    }

    onChange(next, country);
  }

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex min-w-0 gap-2">
        <button
          type="button"
          disabled={disabled}
          aria-expanded={countryPickerOpen}
          aria-controls={`${id}-countries`}
          aria-label={
            isSpanish
              ? `Código de país: ${selectedCountryName}`
              : `Country code: ${selectedCountryName}`
          }
          onClick={() => {
            setSearch("");
            setCountryPickerOpen((current) => !current);
          }}
          className="flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl border border-neutral-300 bg-white px-3 text-sm font-medium text-black disabled:opacity-50"
        >
          <span aria-hidden="true">{getCountryFlag(country)}</span>

          <span>{callingCode}</span>

          <ChevronDown size={14} />
        </button>

        <input
          id={id}
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          value={value}
          disabled={disabled}
          maxLength={30}
          onChange={(event) => updatePhone(event.target.value)}
          placeholder={
            country === "CO"
              ? "300 123 4567"
              : isSpanish
                ? "Número de teléfono"
                : "Phone number"
          }
          className="min-h-12 w-full min-w-0 flex-1 rounded-xl border border-neutral-300 bg-white px-3 py-3 text-base text-black outline-none focus:border-[#1F5A43] focus:ring-2 focus:ring-[#1F5A43]/20"
        />
      </div>

      {countryPickerOpen && (
        <div
          id={`${id}-countries`}
          className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setCountryPickerOpen(false);
            }
          }}
        >
          <div className="flex items-center gap-2 border-b border-neutral-200 px-3 py-2">
            <Search size={18} className="shrink-0 text-neutral-400" />

            <input
              type="search"
              autoFocus
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label={isSpanish ? "Buscar país" : "Search country"}
              placeholder={
                isSpanish
                  ? "Buscar país o código..."
                  : "Search country or code..."
              }
              className="min-h-10 w-full min-w-0 text-base text-black outline-none"
            />
          </div>

          <ul className="max-h-56 divide-y divide-neutral-100 overflow-y-auto">
            {filteredCountries.map((item) => (
              <li key={item.country}>
                <button
                  type="button"
                  disabled={disabled}
                  aria-pressed={country === item.country}
                  onClick={() => {
                    onCountryChange(item.country);
                    setCountryPickerOpen(false);
                    setSearch("");
                  }}
                  className={`flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left text-sm ${
                    country === item.country
                      ? "bg-[#F0F4EE] font-semibold text-[#1F5A43]"
                      : "text-black hover:bg-neutral-50"
                  }`}
                >
                  <span aria-hidden="true">{getCountryFlag(item.country)}</span>

                  <span className="min-w-0 flex-1">{item.displayName}</span>

                  <span className="shrink-0">{item.callingCode}</span>
                </button>
              </li>
            ))}

            {filteredCountries.length === 0 && (
              <li className="p-4 text-center text-sm text-neutral-500">
                {isSpanish
                  ? "No se encontraron países."
                  : "No countries found."}
              </li>
            )}
          </ul>
        </div>
      )}

      {value.trim() !== "" && parsed?.isValid && (
        <p className="text-xs font-medium text-[#1F5A43]">
          ✓ {parsed.formattedNumber}
        </p>
      )}

      {value.trim() !== "" && !parsed?.isValid && (
        <p className="text-xs text-neutral-500">
          {isSpanish
            ? "Ingresa un número válido con su código de país."
            : "Enter a valid phone number with its country code."}
        </p>
      )}
    </div>
  );
}
