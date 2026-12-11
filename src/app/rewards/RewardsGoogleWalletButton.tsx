"use client";

import Image from "next/image";
import { useState } from "react";

type SaveStatus =
  | "idle"
  | "loading"
  | "pending"
  | "sign-in"
  | "limited"
  | "error";

export default function RewardsGoogleWalletButton({ es }: { es: boolean }) {
  const [status, setStatus] = useState<SaveStatus>("idle");

  const messages = es
    ? {
        idle: "",
        loading: "Consultando tu tarjeta…",
        pending:
          "Estamos preparando tu tarjeta. Inténtalo otra vez en unos minutos.",
        "sign-in": "Ingresa de nuevo a TEFF Rewards para agregar tu tarjeta.",
        limited: "Has realizado demasiados intentos. Inténtalo más tarde.",
        error: "No pudimos abrir Google Wallet. Inténtalo de nuevo.",
      }
    : {
        idle: "",
        loading: "Checking your card…",
        pending: "We’re preparing your card. Try again in a few minutes.",
        "sign-in": "Sign in to TEFF Rewards again to add your card.",
        limited: "Too many attempts. Please try again later.",
        error: "We couldn’t open Google Wallet. Please try again.",
      };

  async function saveCard() {
    setStatus("loading");

    try {
      const response = await fetch("/api/wallet/google/save", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
      });

      if (response.status === 202) {
        setStatus("pending");
        return;
      }

      if (response.status === 401) {
        setStatus("sign-in");
        return;
      }

      if (response.status === 429) {
        setStatus("limited");
        return;
      }

      if (!response.ok) {
        setStatus("error");
        return;
      }

      const result = await response.json();

      if (
        result.code !== "WALLET_READY" ||
        typeof result.saveUrl !== "string"
      ) {
        setStatus("error");
        return;
      }

      const url = new URL(result.saveUrl);

      if (
        url.origin !== "https://pay.google.com" ||
        !/^\/gp\/v\/save\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(
          url.pathname,
        )
      ) {
        setStatus("error");
        return;
      }

      setStatus("idle");
      window.location.assign(url.href);
    } catch {
      setStatus("error");
    }
  }

  return (
    <div className="text-center">
      <button
        type="button"
        onClick={saveCard}
        disabled={status === "loading"}
        className="inline-flex rounded-full p-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#254F3B]"
      >
        <Image
          src={`/images/wallet/add-to-google-wallet-${es ? "es" : "en"}.svg`}
          alt={es ? "Agregar a Google Wallet" : "Add to Google Wallet"}
          width={es ? 239 : 199}
          height={55}
          className="h-12 w-auto"
          unoptimized
        />
      </button>

      <p role="status" className="text-sm text-[#254F3B]">
        {messages[status]}
      </p>
    </div>
  );
}
