"use client";

import { useEffect, useState } from "react";

type Customer = {
  id: number;
  name: string;
  phone: string | null;

  loyaltyMember: {
    status: "ACTIVE" | "SUSPENDED";
    enrolledAt: string;
  } | null;
};

type Reward = {
  id: number;
  type: string;
  discountPercent: number;
  maximumDiscount: number;
  minimumPurchase: number;
  expiresAt: string;
  status: string;
};

type MembershipDetail =
  | {
      available: false;
      reason: string;
      message: string;
    }
  | {
      available: true;

      membershipStatus: string;
      programStatus: string;

      requiresOwnerReview: boolean;

      progress: {
        availableStamps: number;
        requiredStamps: number;
        remainingStamps: number;
        availableRewards: number;
      };

      rewards: Reward[];
    };

function money(amount: number) {
  return `$${amount.toLocaleString("es-CO")}`;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("es-CO", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "America/Bogota",
  }).format(new Date(value));
}

export default function RewardsStaffClient() {
  const [query, setQuery] = useState("");

  const [customers, setCustomers] = useState<Customer[]>([]);

  const [selected, setSelected] = useState<Customer | null>(null);

  const [detail, setDetail] = useState<MembershipDetail | null>(null);

  const [searching, setSearching] = useState(false);

  const [loadingDetail, setLoadingDetail] = useState(false);

  const [searchError, setSearchError] = useState("");

  const [detailError, setDetailError] = useState("");

  const [copied, setCopied] = useState(false);

  // Debounced customer search.

  useEffect(() => {
    const controller = new AbortController();

    const normalized = query.trim();

    setCustomers([]);
    setSearchError("");

    if (normalized.length < 2) {
      setSearching(false);

      return () => controller.abort();
    }

    setSearching(true);

    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/loyalty/staff?q=${encodeURIComponent(normalized)}`,
          {
            signal: controller.signal,
            cache: "no-store",
          },
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error);
        }

        if (!controller.signal.aborted) {
          setCustomers(data.customers ?? []);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setSearchError(
            error instanceof Error
              ? error.message
              : "No se pudieron buscar los clientes.",
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setSearching(false);
        }
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  // Load the selected customer's current balance.

  useEffect(() => {
    setDetail(null);
    setDetailError("");
    setCopied(false);

    if (!selected) {
      setLoadingDetail(false);
      return;
    }

    const controller = new AbortController();

    setLoadingDetail(true);

    async function loadMembership() {
      try {
        const response = await fetch(
          `/api/loyalty/staff?customerId=${selected!.id}`,
          {
            signal: controller.signal,
            cache: "no-store",
          },
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error);
        }

        if (!controller.signal.aborted) {
          setDetail(data);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setDetailError(
            error instanceof Error
              ? error.message
              : "No se pudo cargar la membresía.",
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoadingDetail(false);
        }
      }
    }

    void loadMembership();

    return () => controller.abort();
  }, [selected]);

  async function copyEnrollmentLink() {
    try {
      const link = new URL("/rewards", window.location.origin).toString();

      await navigator.clipboard.writeText(link);

      setCopied(true);
    } catch {
      setDetailError(
        "No se pudo copiar el enlace. Abre la página de inscripción.",
      );
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <section className="rounded-2xl border border-neutral-200 bg-white p-5">
        <h2 className="text-lg font-semibold">Buscar cliente</h2>

        <p className="mt-1 text-sm text-neutral-500">
          Consulta por nombre o número de celular.
        </p>

        <input
          type="search"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setSelected(null);
          }}
          placeholder="Nombre o celular"
          aria-label="Buscar cliente"
          className="mt-4 w-full rounded-xl border border-neutral-300 px-4 py-3 text-neutral-900"
        />

        {searching && (
          <p className="mt-4 text-sm text-neutral-500">Buscando clientes...</p>
        )}

        {searchError && (
          <p role="alert" className="mt-4 text-sm text-red-700">
            {searchError}
          </p>
        )}

        {!searching &&
          !searchError &&
          query.trim().length >= 3 &&
          customers.length === 0 && (
            <p className="mt-4 text-sm text-neutral-500">
              No se encontraron clientes.
            </p>
          )}

        <div className="mt-4 space-y-2">
          {customers.map((customer) => (
            <button
              key={customer.id}
              type="button"
              onClick={() => setSelected(customer)}
              className={`w-full rounded-xl border p-4 text-left transition ${
                selected?.id === customer.id
                  ? "border-[#254F3B] bg-[#F0F4EE]"
                  : "border-neutral-200 hover:bg-neutral-50"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">{customer.name}</p>

                  <p className="mt-1 text-xs text-neutral-500">
                    {customer.phone || "Sin celular registrado"}
                  </p>
                </div>

                <span
                  className={`rounded-full px-3 py-1 text-xs font-medium ${
                    customer.loyaltyMember?.status === "ACTIVE"
                      ? "bg-green-100 text-green-800"
                      : "bg-neutral-100 text-neutral-600"
                  }`}
                >
                  {customer.loyaltyMember?.status === "ACTIVE"
                    ? "Activa"
                    : customer.loyaltyMember?.status === "SUSPENDED"
                      ? "Suspendida"
                      : "Sin membresía"}
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-neutral-200 bg-white p-5">
        {!selected ? (
          <div className="py-12 text-center">
            <p className="text-3xl text-[#254F3B]">✧</p>

            <h2 className="mt-3 font-semibold">Selecciona un cliente</h2>

            <p className="mt-2 text-sm text-neutral-500">
              Consulta su membresía y beneficios.
            </p>
          </div>
        ) : (
          <>
            <h2 className="text-xl font-semibold">{selected.name}</h2>

            <p className="mt-1 text-sm text-neutral-500">
              {selected.phone || "Sin celular"}
            </p>

            {loadingDetail && (
              <p className="mt-5 text-sm text-neutral-500">
                Consultando membresía...
              </p>
            )}

            {detailError && (
              <p role="alert" className="mt-4 text-sm text-red-700">
                {detailError}
              </p>
            )}

            {!loadingDetail && detail?.available === false && (
              <div className="mt-5 rounded-xl border border-neutral-200 bg-neutral-50 p-4">
                <p className="font-medium">{detail.message}</p>

                {detail.reason === "MEMBER_NOT_FOUND" &&
                  !selected.loyaltyMember && (
                    <>
                      <p className="mt-3 text-sm leading-relaxed text-neutral-600">
                        Comparte el enlace de inscripción con el cliente para
                        que pueda aceptar los términos y verificar su propio
                        celular.
                      </p>

                      <button
                        type="button"
                        onClick={copyEnrollmentLink}
                        className="mt-4 w-full rounded-xl bg-[#254F3B] px-4 py-3 text-sm font-semibold text-white"
                      >
                        {copied
                          ? "✓ Enlace copiado"
                          : "Copiar enlace de inscripción"}
                      </button>

                      <a
                        href="/rewards"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-3 block text-center text-sm font-medium text-[#254F3B] underline"
                      >
                        Abrir página de inscripción
                      </a>
                    </>
                  )}
              </div>
            )}

            {!loadingDetail && detail?.available === true && (
              <div className="mt-5 space-y-5">
                <div className="rounded-xl bg-[#F0F4EE] p-4">
                  <div className="flex items-center justify-between">
                    <p className="font-semibold text-[#254F3B]">
                      Sellos acumulados
                    </p>

                    <p className="font-semibold text-[#254F3B]">
                      {detail.progress.availableStamps}/
                      {detail.progress.requiredStamps}
                    </p>
                  </div>

                  <div className="mt-4 flex flex-wrap justify-center gap-3">
                    {Array.from(
                      {
                        length: Math.min(detail.progress.requiredStamps, 20),
                      },
                      (_, index) => (
                        <div
                          key={index}
                          className={`flex h-11 w-11 items-center justify-center rounded-full border text-lg ${
                            index < detail.progress.availableStamps
                              ? "border-[#254F3B] bg-[#254F3B] text-[#E8D3A0]"
                              : "border-[#BAC6B9] bg-white text-neutral-400"
                          }`}
                        >
                          {index < detail.progress.availableStamps ? "✓" : "✧"}
                        </div>
                      ),
                    )}
                  </div>

                  <p className="mt-4 text-center text-xs text-neutral-600">
                    Sellos restantes: {detail.progress.remainingStamps}
                  </p>
                </div>

                {detail.requiresOwnerReview && (
                  <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
                    Algunos beneficios requieren revisión administrativa.
                  </p>
                )}

                <h3 className="font-semibold">Recompensas</h3>

                {detail.rewards.length === 0 && (
                  <p className="text-sm text-neutral-500">
                    No hay recompensas registradas.
                  </p>
                )}

                {detail.rewards.map((reward) => (
                  <div
                    key={reward.id}
                    className="rounded-xl border border-[#D6DDCF] bg-[#FAF9F5] p-4"
                  >
                    <p className="text-xs font-medium text-neutral-500">
                      {reward.type === "WELCOME"
                        ? "BIENVENIDA"
                        : "RECOMPENSA DE FIDELIDAD"}
                    </p>

                    <p className="mt-2 text-2xl font-bold text-[#254F3B]">
                      {reward.discountPercent}% de descuento
                    </p>

                    <p className="mt-2 text-sm text-neutral-600">
                      Hasta {money(reward.maximumDiscount)}
                    </p>

                    <p className="text-sm text-neutral-600">
                      Compra mínima: {money(reward.minimumPurchase)}
                    </p>

                    <p className="mt-2 text-xs text-neutral-500">
                      Vence: {formatDate(reward.expiresAt)}
                    </p>

                    <p className="mt-2 text-sm font-medium text-[#254F3B]">
                      {reward.status === "AVAILABLE"
                        ? "Disponible"
                        : reward.status === "REQUIRES_REVIEW"
                          ? "Requiere revisión"
                          : "No elegible"}
                    </p>
                  </div>
                ))}

                <p className="text-xs text-neutral-500">
                  La elegibilidad final de cada recompensa se confirma durante
                  el cobro.
                </p>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
