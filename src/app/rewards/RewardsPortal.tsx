"use client";

import { useCallback, useEffect, useState } from "react";

import RewardsAuthForm from "./RewardsAuthForm";

import RewardsDigitalCard, { type DigitalCard } from "./RewardsDigitalCard";

type Props = {
  termsVersion: string;
  privacyPolicyVersion: string;
};

export default function RewardsPortal({
  termsVersion,
  privacyPolicyVersion,
}: Props) {
  const [card, setCard] = useState<DigitalCard | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refreshCard = useCallback(async () => {
    setError("");

    const response = await fetch("/api/loyalty/card", {
      credentials: "same-origin",
      cache: "no-store",
    });

    if (response.status === 401) {
      setCard(null);
      return;
    }

    const result = await response.json();

    if (!response.ok || !result.success || !result.card) {
      throw new Error("No se pudo cargar tu tarjeta.");
    }

    setCard(result.card);
  }, []);

  useEffect(() => {
    let active = true;

    refreshCard()
      .catch(() => {
        if (active) {
          setError("No se pudo consultar tu membresía.");
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [refreshCard]);

  async function logout() {
    const response = await fetch("/api/loyalty/auth", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "same-origin",
      body: JSON.stringify({
        action: "LOGOUT",
      }),
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
      throw new Error("No se pudo cerrar la sesión.");
    }

    setCard(null);
  }

  if (loading) {
    return (
      <section className="mt-8 rounded-2xl border border-[#D6DDCF] bg-white p-8 text-center">
        <p role="status" className="text-sm text-[#254F3B]">
          Consultando tu tarjeta TEFF Rewards...
        </p>
      </section>
    );
  }

  if (error) {
    return (
      <section className="mt-8 rounded-2xl border border-[#D6DDCF] bg-white p-6 text-center">
        <p role="alert" className="text-sm text-neutral-700">
          {error}
        </p>

        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-4 rounded-xl bg-[#254F3B] px-5 py-3 text-sm font-semibold text-white"
        >
          Volver a intentar
        </button>
      </section>
    );
  }

  if (card) {
    return (
      <RewardsDigitalCard
        card={card}
        onRefresh={refreshCard}
        onLogout={logout}
      />
    );
  }

  return (
    <RewardsAuthForm
      termsVersion={termsVersion}
      privacyPolicyVersion={privacyPolicyVersion}
    />
  );
}
