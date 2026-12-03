"use client";

import { useEffect, useState } from "react";
import InternationalPhoneInput from "@/components/InternationalPhoneInput";
import {
  DEFAULT_PHONE_COUNTRY,
  normalizeInternationalPhone,
} from "@/lib/international-phone";
import type { CountryCode } from "libphonenumber-js";

export type QuickBookingCustomer =
  | {
      kind: "existing";
      id: number;
      name: string;
      phone: string | null;
      email: string | null;
    }
  | {
      kind: "new";
      name: string;
      phone: string;
      email: string;
    };

type ExistingCustomer = {
  id: number;
  name: string;
  phone: string | null;
  email: string | null;
};

type Props = {
  value: QuickBookingCustomer | null;
  onChange: (customer: QuickBookingCustomer | null) => void;
};

export default function QuickBookingCustomerPicker({ value, onChange }: Props) {
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ExistingCustomer[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [phoneCountry, setPhoneCountry] = useState<CountryCode>(
    DEFAULT_PHONE_COUNTRY,
  );
  const [newEmail, setNewEmail] = useState("");
  const [matchingCustomers, setMatchingCustomers] = useState<
    ExistingCustomer[]
  >([]);

  const [matchingPhoneLoading, setMatchingPhoneLoading] = useState(false);

  const [matchingPhoneError, setMatchingPhoneError] = useState("");

  const normalizedNewPhone = normalizeInternationalPhone(
    newPhone,
    phoneCountry,
  );

  useEffect(() => {
    if (mode !== "existing" || value?.kind === "existing") {
      return;
    }

    const phoneDigits = query.replace(/\D/g, "");
    const looksLikePhone = /^[+\d\s().-]+$/.test(query.trim());
    const minimumLength = looksLikePhone
      ? phoneDigits.length >= 3
      : query.trim().length >= 2;

    if (!minimumLength) {
      return;
    }

    const controller = new AbortController();

    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError("");

      try {
        const response = await fetch(
          `/api/staff/quick-booking/customers?q=${encodeURIComponent(query.trim())}`,
          {
            signal: controller.signal,
            cache: "no-store",
          },
        );

        const data = (await response.json()) as {
          customers?: ExistingCustomer[];
          error?: string;
        };

        if (!response.ok) {
          throw new Error(data.error ?? "No se pudieron buscar clientes.");
        }

        if (!controller.signal.aborted) {
          setResults(data.customers ?? []);
        }
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError(
            cause instanceof Error
              ? cause.message
              : "No se pudieron buscar clientes.",
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, mode, value]);

  // Suggest existing customers after a valid phone number is entered.
  useEffect(() => {
    setMatchingCustomers([]);
    setMatchingPhoneError("");
    setMatchingPhoneLoading(false);

    if (mode !== "new" || !normalizedNewPhone) {
      return;
    }

    const controller = new AbortController();

    const timer = window.setTimeout(async () => {
      setMatchingPhoneLoading(true);

      try {
        const response = await fetch(
          `/api/staff/quick-booking/customers?exactPhone=${encodeURIComponent(normalizedNewPhone)}`,
          {
            signal: controller.signal,
            cache: "no-store",
          },
        );

        const data = (await response.json()) as {
          customers?: ExistingCustomer[];
          error?: string;
        };

        if (!response.ok) {
          throw new Error(data.error ?? "No se pudo verificar el número.");
        }

        if (!controller.signal.aborted) {
          setMatchingCustomers(data.customers ?? []);
        }
      } catch {
        if (!controller.signal.aborted) {
          setMatchingPhoneError(
            "No se pudo verificar si el cliente ya existe.",
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setMatchingPhoneLoading(false);
        }
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [mode, normalizedNewPhone]);

  function switchMode(next: "existing" | "new") {
    setMode(next);
    setResults([]);
    setError("");
    onChange(null);

    if (next === "new") {
      onChange({
        kind: "new",
        name: newName,
        phone: normalizeInternationalPhone(newPhone, phoneCountry) ?? "",
        email: newEmail,
      });
    }
  }

  function updateNewCustomer(
    name: string,
    phone: string,
    email: string,
    country: CountryCode = phoneCountry,
  ) {
    setNewName(name);
    setNewPhone(phone);
    setNewEmail(email);

    const normalizedPhone = normalizeInternationalPhone(phone, country);

    onChange({
      kind: "new",
      name,
      phone: normalizedPhone ?? "",
      email,
    });
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => switchMode("existing")}
          className={`min-h-11 rounded-xl px-4 py-2 text-sm font-semibold ${
            mode === "existing"
              ? "bg-[#1F5A43] text-white"
              : "border border-neutral-300 bg-white text-black"
          }`}
        >
          Buscar cliente
        </button>

        <button
          type="button"
          onClick={() => switchMode("new")}
          className={`min-h-11 rounded-xl px-4 py-2 text-sm font-semibold ${
            mode === "new"
              ? "bg-[#1F5A43] text-white"
              : "border border-neutral-300 bg-white text-black"
          }`}
        >
          Cliente nuevo
        </button>
      </div>

      {mode === "existing" ? (
        <div className="space-y-3">
          {value?.kind === "existing" ? (
            <div className="rounded-xl border border-green-200 bg-green-50 p-4">
              <p className="font-semibold text-black">{value.name}</p>
              <p className="text-sm text-neutral-600">
                {value.phone ?? "Sin teléfono"}
              </p>

              <button
                type="button"
                onClick={() => {
                  onChange(null);
                  setQuery("");
                  setResults([]);
                }}
                className="mt-3 text-sm font-semibold text-[#1F5A43]"
              >
                Cambiar cliente
              </button>
            </div>
          ) : (
            <>
              <label
                htmlFor="quick-booking-customer-search"
                className="block text-sm font-medium text-black"
              >
                Buscar por nombre o teléfono
              </label>

              <input
                id="quick-booking-customer-search"
                type="search"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setResults([]);
                  setError("");
                }}
                placeholder="Nombre o celular"
                autoComplete="off"
                maxLength={100}
                className="min-h-12 w-full rounded-xl border border-neutral-300 bg-white px-4 text-base text-black"
              />

              {loading && (
                <p role="status" className="text-sm text-neutral-600">
                  Buscando clientes...
                </p>
              )}

              {error && (
                <p role="alert" className="text-sm text-red-700">
                  {error}
                </p>
              )}

              {results.length > 0 && (
                <ul className="max-h-64 divide-y divide-neutral-200 overflow-y-auto rounded-xl border border-neutral-200 bg-white">
                  {results.map((customer) => (
                    <li key={customer.id}>
                      <button
                        type="button"
                        onClick={() => {
                          onChange({
                            kind: "existing",
                            ...customer,
                          });
                          setResults([]);
                        }}
                        className="flex min-h-14 w-full flex-col px-4 py-3 text-left hover:bg-neutral-50"
                      >
                        <span className="font-semibold text-black">
                          {customer.name}
                        </span>

                        <span className="text-sm text-neutral-600">
                          {customer.phone ?? "Sin teléfono"}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {!loading &&
                !error &&
                query.trim().length >= 2 &&
                results.length === 0 && (
                  <p className="text-sm text-neutral-600">
                    No hay resultados. También puedes crear un cliente nuevo.
                  </p>
                )}
            </>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div>
            <label
              htmlFor="quick-booking-new-name"
              className="block text-sm font-medium text-black"
            >
              Nombre completo
            </label>

            <input
              id="quick-booking-new-name"
              value={newName}
              onChange={(event) =>
                updateNewCustomer(event.target.value, newPhone, newEmail)
              }
              maxLength={100}
              autoComplete="name"
              className="mt-2 min-h-12 w-full rounded-xl border border-neutral-300 bg-white px-4 text-base text-black"
            />
          </div>

          <div>
            <label
              htmlFor="quick-booking-new-phone"
              className="block text-sm font-medium text-black"
            >
              Celular
            </label>

            <div className="mt-2">
              <InternationalPhoneInput
                id="quick-booking-new-phone"
                value={newPhone}
                country={phoneCountry}
                language="es"
                onCountryChange={(country) => {
                  setPhoneCountry(country);

                  updateNewCustomer(newName, newPhone, newEmail, country);
                }}
                onChange={(phone, country) =>
                  updateNewCustomer(newName, phone, newEmail, country)
                }
              />
              {matchingPhoneLoading && (
                <p role="status" className="mt-2 text-xs text-neutral-500">
                  Verificando si el cliente ya existe...
                </p>
              )}

              {matchingPhoneError && (
                <p role="alert" className="mt-2 text-xs text-amber-700">
                  {matchingPhoneError}
                </p>
              )}

              {matchingCustomers.length > 0 && (
                <div className="mt-3 space-y-3 rounded-xl border border-[#D6DDCF] bg-[#F0F4EE] p-3">
                  <div>
                    <p className="text-sm font-semibold text-[#1F5A43]">
                      Cliente existente encontrado
                    </p>

                    <p className="mt-1 text-xs text-neutral-600">
                      Este número ya está registrado. Selecciona el perfil
                      correspondiente para conservar su historial.
                    </p>
                  </div>

                  {matchingCustomers.map((customer) => (
                    <div
                      key={customer.id}
                      className="rounded-lg border border-neutral-200 bg-white p-3"
                    >
                      <p className="break-words text-sm font-semibold text-black">
                        {customer.name}
                      </p>

                      <p className="mt-1 text-xs text-neutral-600">
                        {customer.phone}
                      </p>

                      <button
                        type="button"
                        onClick={() => {
                          setMode("existing");
                          setQuery("");
                          setResults([]);
                          setMatchingCustomers([]);
                          setMatchingPhoneError("");

                          onChange({
                            kind: "existing",
                            ...customer,
                          });
                        }}
                        className="mt-3 min-h-11 w-full rounded-lg bg-[#1F5A43] px-3 text-sm font-semibold text-white"
                      >
                        Usar cliente existente
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div>
            <label
              htmlFor="quick-booking-new-email"
              className="block text-sm font-medium text-black"
            >
              Correo electrónico (opcional)
            </label>

            <input
              id="quick-booking-new-email"
              type="email"
              value={newEmail}
              onChange={(event) =>
                updateNewCustomer(newName, newPhone, event.target.value)
              }
              maxLength={254}
              autoComplete="email"
              className="mt-2 min-h-12 w-full rounded-xl border border-neutral-300 bg-white px-4 text-base text-black"
            />
          </div>
        </div>
      )}
    </section>
  );
}
