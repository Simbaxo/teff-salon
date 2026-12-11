"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useLanguage } from "@/context/LanguageContext";
import RewardsAuthForm from "./RewardsAuthForm";
import RewardsDigitalCard, { type DigitalCard } from "./RewardsDigitalCard";
import type { PublicRewardsProgram } from "@/lib/loyalty/public-program-config";
import { isValidLoyaltyReferralCode } from "@/lib/loyalty/referral-code";

type Props = {
  program: PublicRewardsProgram;
  enrollmentAvailable: boolean;
  termsVersion: string;
  privacyPolicyVersion: string;
  onCardStateChange: (hasCard: boolean) => void;
};

export default function RewardsPortal({
  program,
  enrollmentAvailable,
  termsVersion,
  privacyPolicyVersion,
  onCardStateChange,
}: Props) {
  const { language } = useLanguage();
  const es = language === "es";
  const searchParams = useSearchParams();
  const walletStatus = searchParams.get("wallet");
  const referralCode = searchParams.get("ref");

  const [card, setCard] = useState<DigitalCard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    onCardStateChange(card !== null);
  }, [card, onCardStateChange]);

  const refreshCard = useCallback(async () => {
    setError(false);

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
      throw new Error("CARD_UNAVAILABLE");
    }

    setCard(result.card);
  }, []);

  useEffect(() => {
    let active = true;

    refreshCard()
      .catch(() => {
        if (active) {
          setError(true);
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
      cache: "no-store",
      body: JSON.stringify({
        action: "LOGOUT",
      }),
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
      throw new Error("LOGOUT_FAILED");
    }

    setCard(null);
  }

  if (loading) {
    return (
      <section className="mt-8 rounded-2xl border border-[#D6DDCF] bg-white p-8 text-center">
        <p role="status" className="text-sm text-[#254F3B]">
          {es
            ? "Consultando tu tarjeta TEFF Rewards..."
            : "Loading your TEFF Rewards card..."}
        </p>
      </section>
    );
  }

  if (error) {
    return (
      <section className="mt-8 rounded-2xl border border-[#D6DDCF] bg-white p-6 text-center">
        <p role="alert" className="text-sm text-neutral-700">
          {es
            ? "No se pudo consultar tu membresía."
            : "We couldn't load your membership."}
        </p>

        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-4 min-h-11 rounded-xl bg-[#254F3B] px-5 py-3 text-sm font-medium text-white"
        >
          {es ? "Volver a intentar" : "Try again"}
        </button>
      </section>
    );
  }

  let walletMessage: string | null = null;

  if (walletStatus === "sign-in" && !card) {
    walletMessage = es
      ? "Ingresa nuevamente a TEFF Rewards para agregar tu tarjeta."
      : "Sign in to TEFF Rewards again to add your card.";
  } else if (walletStatus === "rate-limited" && card) {
    walletMessage = es
      ? "Has realizado demasiados intentos. Inténtalo más tarde."
      : "Too many attempts. Please try again later.";
  } else if (walletStatus === "download-error" && card) {
    walletMessage = es
      ? "No pudimos descargar tu tarjeta. Inténtalo de nuevo."
      : "We couldn't download your card. Please try again.";
  }

  return (
    <>
      {walletMessage && (
        <p
          role="alert"
          className="mb-6 mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900"
        >
          {walletMessage}
        </p>
      )}

      {card ? (
        <RewardsDigitalCard
          card={card}
          onRefresh={refreshCard}
          onLogout={logout}
        />
      ) : (
        <RewardsAuthForm
          key={`${program.version}:${enrollmentAvailable}`}
          program={program}
          enrollmentAvailable={enrollmentAvailable}
          termsVersion={termsVersion}
          privacyPolicyVersion={privacyPolicyVersion}
          referralCode={isValidLoyaltyReferralCode(referralCode) ? referralCode : undefined}
        />
      )}
    </>
  );
}
