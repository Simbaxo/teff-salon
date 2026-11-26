"use client";

import { useState } from "react";
import Link from "next/link";

type Props = {
  whatsappConsent: boolean;
  onRefresh: () => Promise<void>;
};

export default function RewardsPreferences({
  whatsappConsent,
  onRefresh,
}: Props) {
  const [currentConsent, setCurrentConsent] = useState(whatsappConsent);

  const [consent, setConsent] = useState(whatsappConsent);

  const [saving, setSaving] = useState(false);

  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const changed = consent !== currentConsent;

  async function savePreferences() {
    if (saving || !changed) {
      return;
    }

    setSaving(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch("/api/loyalty/auth", {
        method: "POST",

        headers: {
          "Content-Type": "application/json",
        },

        credentials: "same-origin",

        body: JSON.stringify({
          action: "UPDATE_PREFERENCES",
          whatsappConsent: consent,
        }),
      });

      const result = await response.json();

      if (response.status === 401) {
        window.location.replace("/rewards");
        return;
      }

      if (!response.ok || !result.success) {
        throw new Error(
          result.message || "No se pudieron actualizar tus preferencias.",
        );
      }

      setCurrentConsent(result.preferences.whatsappConsent);

      setConsent(result.preferences.whatsappConsent);

      setMessage("Tus preferencias se actualizaron correctamente.");

      try {
        await onRefresh();
      } catch {
        setMessage(
          "Preferencias guardadas. Actualiza tu tarjeta para consultar los datos recientes.",
        );
      }
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "No se pudo completar la solicitud.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rounded-2xl border border-[#D6DDCF] bg-white p-5">
      <h2 className="text-lg font-semibold text-[#254F3B]">Mis preferencias</h2>

      <div className="mt-5 flex items-start justify-between gap-4">
        <div className="flex-1">
          <p
            id="rewards-whatsapp-label"
            className="text-sm font-semibold text-[#254F3B]"
          >
            Comunicaciones por WhatsApp
          </p>

          <p className="mt-2 text-sm leading-relaxed text-neutral-600">
            Recibe novedades, promociones y beneficios exclusivos de TEFF.
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={consent}
          aria-labelledby="rewards-whatsapp-label"
          disabled={saving}
          onClick={() => {
            setConsent(!consent);
            setMessage("");
            setError("");
          }}
          className={`relative h-8 w-14 shrink-0 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#254F3B] disabled:opacity-50 ${
            consent ? "bg-[#254F3B]" : "bg-neutral-300"
          }`}
        >
          <span
            className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow-sm transition-transform ${
              consent ? "translate-x-1" : "-translate-x-5"
            }`}
          />
        </button>
      </div>

      <p className="mt-4 text-xs leading-relaxed text-neutral-500">
        Esta autorización es opcional. Tus recompensas no se verán afectadas si
        decides desactivarla. Puedes cambiar tu decisión en cualquier momento.
      </p>

      <Link
        href="/privacidad"
        className="mt-3 inline-block text-xs font-medium text-[#254F3B] underline"
      >
        Consultar política de privacidad
      </Link>

      <button
        type="button"
        disabled={saving || !changed}
        onClick={() => void savePreferences()}
        className="mt-5 w-full rounded-xl bg-[#254F3B] px-4 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
      >
        {saving ? "Guardando..." : "Guardar preferencias"}
      </button>

      {message && (
        <p
          role="status"
          className="mt-3 rounded-xl bg-green-50 p-3 text-sm text-green-800"
        >
          ✓ {message}
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700"
        >
          {error}
        </p>
      )}
    </section>
  );
}
