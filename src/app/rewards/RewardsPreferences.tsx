"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { useLanguage } from "@/context/LanguageContext";

type Props = {
  whatsappConsent: boolean;
  appointmentWhatsappConsent: boolean;
  onRefresh: () => Promise<void>;
};

type Feedback = "saved" | "refresh-required" | "error" | null;

export default function RewardsPreferences({
  whatsappConsent,
  appointmentWhatsappConsent,
  onRefresh,
}: Props) {
  const { language } = useLanguage();

  const es = language === "es";

  const [currentConsent, setCurrentConsent] = useState(whatsappConsent);

  const [consent, setConsent] = useState(whatsappConsent);
  const [currentAppointmentConsent, setCurrentAppointmentConsent] = useState(
    appointmentWhatsappConsent,
  );
  const [appointmentConsent, setAppointmentConsent] = useState(
    appointmentWhatsappConsent,
  );

  const [saving, setSaving] = useState(false);

  const [feedback, setFeedback] = useState<Feedback>(null);

  useEffect(() => {
    setCurrentConsent(whatsappConsent);
    setConsent(whatsappConsent);
  }, [whatsappConsent]);

  useEffect(() => {
    setCurrentAppointmentConsent(appointmentWhatsappConsent);
    setAppointmentConsent(appointmentWhatsappConsent);
  }, [appointmentWhatsappConsent]);

  const appointmentConsentChanged =
    appointmentConsent !== currentAppointmentConsent;
  const changed = consent !== currentConsent || appointmentConsentChanged;

  function t(spanish: string, english: string) {
    return es ? spanish : english;
  }

  async function savePreferences() {
    if (saving || !changed) return;

    setSaving(true);
    setFeedback(null);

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
          appointmentWhatsappConsent: appointmentConsentChanged
            ? appointmentConsent
            : undefined,
        }),
      });

      const result = await response.json();

      if (response.status === 401) {
        window.location.replace("/rewards");
        return;
      }

      if (
        !response.ok ||
        !result.success ||
        typeof result.preferences?.whatsappConsent !== "boolean" ||
        typeof result.preferences?.appointmentWhatsappConsent !== "boolean"
      ) {
        throw new Error("PREFERENCES_UPDATE_FAILED");
      }

      const savedConsent = result.preferences.whatsappConsent;

      setCurrentConsent(savedConsent);
      setConsent(savedConsent);
      setCurrentAppointmentConsent(
        result.preferences.appointmentWhatsappConsent,
      );
      setAppointmentConsent(result.preferences.appointmentWhatsappConsent);

      setFeedback("saved");

      try {
        await onRefresh();
      } catch {
        setFeedback("refresh-required");
      }
    } catch {
      setFeedback("error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rounded-2xl border border-[#D6DDCF] bg-white p-4 sm:p-5">
      <h2 className="font-serif text-2xl text-[#254F3B]">
        {t("Mis preferencias", "My preferences")}
      </h2>

      <div className="mt-5 flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <p
            id="rewards-whatsapp-label"
            className="text-sm font-medium text-[#254F3B]"
          >
            {t("Novedades de Rewards por WhatsApp", "Rewards news on WhatsApp")}
          </p>

          <p className="mt-2 text-sm leading-relaxed text-neutral-600">
            {t(
              "Recibe novedades, promociones y beneficios exclusivos de TEFF.",
              "Receive news, special offers and exclusive benefits from TEFF.",
            )}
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
            setFeedback(null);
          }}
          className={`relative flex h-11 w-14 shrink-0 items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#254F3B] disabled:opacity-50`}
        >
          <span
            className={`absolute inset-x-0 h-8 rounded-full transition-colors ${
              consent ? "bg-[#254F3B]" : "bg-neutral-300"
            }`}
          />

          <span
            className={`absolute left-1 h-6 w-6 rounded-full bg-white shadow-sm transition-transform ${
              consent ? "translate-x-6" : "translate-x-0"
            }`}
          />
        </button>
      </div>

      <label className="mt-5 flex cursor-pointer items-start justify-between gap-4 border-t border-[#D6DDCF] pt-5">
        <span className="min-w-0 flex-1">
          <span className="text-sm font-medium text-[#254F3B]">
            {t("Avisos de citas por WhatsApp", "WhatsApp appointment updates")}
          </span>
          <span className="mt-2 block text-sm leading-relaxed text-neutral-600">
            {t(
              "Recibe confirmaciones, recordatorios, cambios y cancelaciones de tus futuras reservas en línea cuando inicies sesión y uses tu número verificado.",
              "Receive confirmations, reminders, changes, and cancellations for future online bookings when signed in with your verified number.",
            )}
          </span>
        </span>
        <input
          type="checkbox"
          checked={appointmentConsent}
          disabled={saving}
          onChange={(event) => {
            setAppointmentConsent(event.target.checked);
            setFeedback(null);
          }}
          className="mt-1 h-5 w-5 shrink-0 accent-[#254F3B] disabled:opacity-50"
        />
      </label>

      <p className="mt-4 text-xs leading-relaxed text-neutral-600">
        {t(
          "Esta autorización es opcional. Tus recompensas no se verán afectadas si decides desactivarla. Puedes cambiar tu decisión en cualquier momento.",
          "This permission is optional. Turning it off will not affect your rewards. You can change your preference at any time.",
        )}
      </p>

      <Link
        href="/privacidad"
        className="mt-3 inline-block text-xs font-medium text-[#254F3B] underline"
      >
        {t(
          "Consultar política de privacidad",
          "Read our privacy policy (Spanish)",
        )}
      </Link>

      <button
        type="button"
        disabled={saving || !changed}
        onClick={() => void savePreferences()}
        className="mt-5 min-h-12 w-full rounded-xl bg-[#254F3B] px-4 py-3 text-sm font-medium text-white disabled:cursor-not-allowed disabled:bg-[#E8EDE3] disabled:text-[#52685A]"
      >
        {saving
          ? t("Guardando...", "Saving...")
          : t("Guardar preferencias", "Save preferences")}
      </button>

      {feedback && (
        <p
          role={feedback === "error" ? "alert" : "status"}
          className={`mt-3 rounded-xl p-3 text-sm ${
            feedback === "error"
              ? "bg-red-50 text-red-700"
              : "bg-green-50 text-green-800"
          }`}
        >
          {feedback === "saved"
            ? t(
                "✓ Tus preferencias se actualizaron correctamente.",
                "✓ Your preferences have been updated.",
              )
            : feedback === "refresh-required"
              ? t(
                  "Preferencias guardadas. Actualiza tu tarjeta para consultar los datos recientes.",
                  "Preferences saved. Refresh your card to see the latest information.",
                )
              : t(
                  "No se pudieron actualizar tus preferencias. Intenta nuevamente.",
                  "We couldn't update your preferences. Please try again.",
                )}
        </p>
      )}
    </section>
  );
}
