"use client";

import { useState } from "react";
import { useLanguage } from "@/context/LanguageContext";
import { isValidLoyaltyReferralCode } from "@/lib/loyalty/referral-code";

export default function RewardsReferralLink() {
  const { language } = useLanguage();
  const es = language === "es";
  const [link, setLink] = useState("");
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState("");

  async function generateLink() {
    setLoading(true);
    setFeedback("");
    try {
      const response = await fetch("/api/loyalty/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ action: "CREATE_REFERRAL_LINK" }),
      });
      if (response.status === 401) {
        window.location.replace("/rewards");
        return;
      }
      const result = await response.json();
      if (
        !response.ok || result.success !== true || !isValidLoyaltyReferralCode(result.code)
      ) {
        throw new Error("REFERRAL_LINK_UNAVAILABLE");
      }

      const url = new URL("/rewards", window.location.origin);
      url.searchParams.set("ref", result.code);
      setLink(url.href);
    } catch {
      setFeedback(es ? "No pudimos generar el enlace. Intenta de nuevo." : "Couldn't create the link. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setFeedback(es ? "Enlace copiado." : "Link copied.");
    } catch {
      setFeedback(es ? "Selecciona el enlace para copiarlo." : "Select the link to copy it.");
    }
  }

  return (
    <section className="rounded-2xl border border-[#D6DDCF] bg-white p-4 sm:p-5">
      <h2 className="font-serif text-2xl text-[#254F3B]">
        {es ? "Invita a una amiga" : "Invite a friend"}
      </h2>
      <p className="mt-2 text-sm text-neutral-600">
        {es
          ? "Cuando una nueva clienta que se inscribió con tu enlace complete su primera visita elegible, recibirás un 10% de descuento."
          : "Get 10% off when a new customer who joined through your link completes their first eligible visit."}
      </p>
      {link ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <input
            aria-label={es ? "Tu enlace de invitación" : "Your invitation link"}
            value={link}
            readOnly
            onFocus={(event) => event.currentTarget.select()}
            className="min-h-11 min-w-0 flex-1 rounded-lg border border-[#D6DDCF] px-3 text-sm"
          />
          <button
            type="button"
            onClick={() => void copyLink()}
            className="min-h-11 rounded-lg border border-[#254F3B] px-3 text-sm font-medium text-[#254F3B]"
          >
            {es ? "Copiar enlace" : "Copy link"}
          </button>
        </div>
      ) : (
        <button
          type="button"
          disabled={loading}
          onClick={() => void generateLink()}
          className="mt-3 min-h-11 rounded-lg bg-[#254F3B] px-4 text-sm font-medium text-white disabled:opacity-50"
        >
          {loading ? (es ? "Generando…" : "Creating…") : (es ? "Obtener mi enlace" : "Get my link")}
        </button>
      )}
      {feedback && <p className="mt-3 text-sm text-neutral-600" role="status">{feedback}</p>}
    </section>
  );
}
