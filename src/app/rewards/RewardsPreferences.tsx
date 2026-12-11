"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { useLanguage } from "@/context/LanguageContext";
import { getBirthdayMonthLength, isValidBirthdayMonthDay } from "@/lib/loyalty/birthday";

type Props = {
  whatsappConsent: boolean;
  appointmentWhatsappConsent: boolean;
  birthdayMonthDay?: string | null;
  onRefresh: () => Promise<void>;
};

type Feedback = "saved" | "refresh-required" | "error" | null;

export default function RewardsPreferences({
  whatsappConsent,
  appointmentWhatsappConsent,
  birthdayMonthDay,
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

  const [savedBirthday, setSavedBirthday] = useState(birthdayMonthDay ?? null);
  const [birthdayMonth, setBirthdayMonth] = useState(birthdayMonthDay?.slice(0, 2) ?? "");
  const [birthdayDay, setBirthdayDay] = useState(birthdayMonthDay?.slice(3) ?? "");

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
  useEffect(() => {
    setSavedBirthday(birthdayMonthDay ?? null);
    setBirthdayMonth(birthdayMonthDay?.slice(0, 2) ?? "");
    setBirthdayDay(birthdayMonthDay?.slice(3) ?? "");
  }, [birthdayMonthDay]);

  const birthdayAvailable = birthdayMonthDay !== undefined;
  const birthday = birthdayMonth || birthdayDay
    ? `${birthdayMonth}-${birthdayDay}`
    : null;
  const birthdayValid =
    !birthdayAvailable || birthday === null || isValidBirthdayMonthDay(birthday);
  const birthdayChanged = birthdayAvailable && birthday !== savedBirthday;
  const changed =
    consent !== currentConsent || appointmentConsentChanged || birthdayChanged;

  const monthFormatter = new Intl.DateTimeFormat(es ? "es-CO" : "en", {
    month: "long",
    timeZone: "UTC",
  });

  function t(spanish: string, english: string) {
    return es ? spanish : english;
  }

  async function savePreferences() {
    if (saving || !changed || !birthdayValid) return;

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
          birthdayMonthDay: birthdayChanged ? birthday : undefined,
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
        typeof result.preferences?.appointmentWhatsappConsent !== "boolean" ||
        (birthdayChanged && result.preferences.birthdayMonthDay !== birthday)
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

      if (birthdayChanged) setSavedBirthday(birthday);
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

      {birthdayAvailable && (
        <fieldset className="mt-5 border-t border-[#D6DDCF] pt-5">
          <legend className="sr-only">{t("Cumpleaños", "Birthday")}</legend>
          <p className="text-sm font-medium text-[#254F3B]">
            {t("Cumpleaños (opcional)", "Birthday (optional)")}
          </p>
          <p id="rewards-birthday-help" className="mt-2 text-sm text-neutral-600">
            {t(
              "Es opcional. Guardamos solo el día y el mes para gestionar tu recompensa de cumpleaños. Puedes cambiarlo o eliminarlo aquí.",
              "This is optional. We store only the day and month to administer your birthday reward. You can change or remove it here.",
            )}
          </p>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <label className="text-sm font-medium text-[#254F3B]">
              {t("Día", "Day")}
              <select
                value={birthdayDay}
                disabled={saving}
                aria-describedby="rewards-birthday-help"
                onChange={(event) => {
                  setBirthdayDay(event.target.value);
                  setFeedback(null);
                }}
                className="mt-1 block min-h-11 w-full rounded-lg border border-[#D6DDCF] bg-white px-3"
              >
                <option value="">{t("Selecciona el día", "Select day")}</option>
                {Array.from({ length: getBirthdayMonthLength(Number(birthdayMonth)) || 31 }, (_, index) => {
                  const day = String(index + 1).padStart(2, "0");
                  return <option key={day} value={day}>{index + 1}</option>;
                })}
              </select>
            </label>
            <label className="text-sm font-medium text-[#254F3B]">
              {t("Mes", "Month")}
              <select
                value={birthdayMonth}
                disabled={saving}
                aria-describedby="rewards-birthday-help"
                onChange={(event) => {
                  const month = event.target.value;
                  setBirthdayMonth(month);
                  if (month && Number(birthdayDay) > getBirthdayMonthLength(Number(month))) {
                    setBirthdayDay("");
                  }
                  setFeedback(null);
                }}
                className="mt-1 block min-h-11 w-full rounded-lg border border-[#D6DDCF] bg-white px-3"
              >
                <option value="">{t("Selecciona el mes", "Select month")}</option>
                {Array.from({ length: 12 }, (_, index) => {
                  const month = String(index + 1).padStart(2, "0");
                  const label = monthFormatter.format(new Date(Date.UTC(2000, index, 1)));
                  return <option key={month} value={month}>{label}</option>;
                })}
              </select>
            </label>
          </div>
          {!birthdayValid && (
            <p className="mt-2 text-sm text-neutral-600" role="status">
              {t("Selecciona un día y un mes válidos.", "Select a valid day and month.")}
            </p>
          )}
          {birthday !== null && (
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setBirthdayMonth("");
                setBirthdayDay("");
                setFeedback(null);
              }}
              className="mt-3 text-sm font-medium text-[#254F3B] underline disabled:opacity-50"
            >
              {t("Quitar mi cumpleaños", "Remove my birthday")}
            </button>
          )}
        </fieldset>
      )}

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
        disabled={saving || !changed || !birthdayValid}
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
