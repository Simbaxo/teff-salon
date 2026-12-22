"use client";

import { useState } from "react";
import Link from "next/link";

import { useLanguage } from "@/context/LanguageContext";

import type { PublicRewardsProgram } from "@/lib/loyalty/public-program-config";
import {
  classifyRewardsEnrollmentSource,
  REWARDS_ATTRIBUTION_CONSENT_VERSION,
  type RewardsEnrollmentSource,
} from "@/lib/loyalty/enrollment-attribution";

type Props =
  | {
      program: PublicRewardsProgram;
      enrollmentAvailable: boolean;
      termsVersion: string;
      privacyPolicyVersion: string;
      referralCode?: string;
      onAuthenticated?: never;
    }
  | {
      onAuthenticated: () => void | Promise<void>;
      program?: never;
      enrollmentAvailable?: never;
      termsVersion?: never;
      privacyPolicyVersion?: never;
      referralCode?: never;
    };

type AuthMode = "enroll" | "login";

type Challenge = {
  challengeId: string;
  phone: string;
  expiresAt: string;
  enrollmentSource?: RewardsEnrollmentSource;
};

type AuthResult = {
  success: boolean;
  reason?: string;
  message?: string;
  challengeId?: string;
  expiresAt?: string;
};

const englishErrors: Record<string, string> = {
  INVALID_PHONE: "Enter a valid mobile number.",

  INVALID_NAME: "Enter your full name.",

  CONSENT_REQUIRED: "Please accept the terms and privacy policy.",

  INVALID_CONSENT: "Your consent information is invalid.",

  RESEND_TOO_SOON: "Please wait before requesting another code.",

  VERIFICATION_RATE_LIMIT:
    "Too many verification requests. Please try again later.",

  VERIFICATION_EXPIRED: "Your code has expired. Request a new one.",

  VERIFICATION_LOCKED: "You have reached the maximum number of attempts.",

  INVALID_VERIFICATION_CODE: "The verification code is incorrect.",

  INVALID_VERIFICATION: "Request a new verification code.",

  MEMBER_ALREADY_ENROLLED:
    "You already have a TEFF Rewards membership. Please sign in.",

  MEMBER_NOT_FOUND: "You do not have a TEFF Rewards membership yet.",

  PROGRAM_INACTIVE: "TEFF Rewards is currently unavailable.",

  REQUIRES_OWNER_REVIEW:
    "Your membership requires review. Please contact TEFF.",

  VERIFICATION_DELIVERY_FAILED:
    "We couldn't send your verification code. Please try again later.",

  POLICY_VERSION_CHANGED:
    "Our terms have changed. Refresh the page and review them again.",

  CONCURRENT_REQUEST: "Please try again in a few seconds.",
};

function GiftIcon() {
  return (
    <svg
      aria-hidden="true"
      width="25"
      height="25"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="mx-auto"
    >
      <rect x="3" y="8" width="18" height="4" rx="1" />
      <path d="M5 12v9h14v-9M12 8v13" />
      <path d="M12 8H7.5A2.5 2.5 0 1 1 10 5.5L12 8Z" />
      <path d="M12 8h4.5A2.5 2.5 0 1 0 14 5.5L12 8Z" />
    </svg>
  );
}

function SparkleIcon() {
  return (
    <svg
      aria-hidden="true"
      width="25"
      height="25"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
      className="mx-auto"
    >
      <path d="M12 2L14.8 9.2L22 12L14.8 14.8L12 22L9.2 14.8L2 12L9.2 9.2Z" />
    </svg>
  );
}

function ShieldIcon() {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 3L21 7V12C21 17 16 21 12 22C8 21 3 17 3 12V7L12 3Z" />
      <path d="M8 12L11 15L16 9" />
    </svg>
  );
}

export default function RewardsAuthForm({
  program,
  enrollmentAvailable = false,
  termsVersion,
  privacyPolicyVersion,
  referralCode,
  onAuthenticated,
}: Props) {
  const { language } = useLanguage();

  const es = language === "es";

  const [mode, setMode] = useState<AuthMode>(
    enrollmentAvailable ? "enroll" : "login",
  );

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");

  const [acceptedTerms, setAcceptedTerms] = useState(false);

  const [acceptedPrivacyPolicy, setAcceptedPrivacyPolicy] = useState(false);

  const [whatsappConsent, setWhatsappConsent] = useState(false);
  const [attributionConsent, setAttributionConsent] = useState(false);

  const [challenge, setChallenge] = useState<Challenge | null>(null);

  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  function t(spanish: string, english: string) {
    return es ? spanish : english;
  }

  async function sendRequest(
    body: Record<string, unknown>,
  ): Promise<AuthResult> {
    const response = await fetch("/api/loyalty/auth", {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
      },

      credentials: "same-origin",
      cache: "no-store",

      body: JSON.stringify(body),
    });

    const result: AuthResult = await response.json();

    if (!response.ok || !result.success) {
      throw new Error(
        es
          ? result.message || "No se pudo completar la solicitud."
          : englishErrors[result.reason ?? ""] ||
              "We couldn't complete your request. Please try again.",
      );
    }

    return result;
  }

  function changeMode(nextMode: AuthMode) {
    if (loading) return;
    if (nextMode === "enroll" && !enrollmentAvailable) return;

    setMode(nextMode);
    setChallenge(null);
    setCode("");
    setError("");
  }

  async function requestCode() {
    if (loading) return;
    if (mode === "enroll" && !enrollmentAvailable) return;

    if (mode === "enroll") {
      if (name.trim().length < 2) {
        setError(t("Ingresa tu nombre completo.", "Enter your full name."));

        return;
      }

      if (!acceptedTerms || !acceptedPrivacyPolicy) {
        setError(
          t(
            "Debes aceptar los términos y la política de privacidad.",
            "Please accept the terms and privacy policy.",
          ),
        );

        return;
      }
    }

    const submittedPhone = phone.trim();

    if (!submittedPhone) {
      setError(t("Ingresa tu número de celular.", "Enter your mobile number."));

      return;
    }

    setLoading(true);
    setError("");

    try {
      const enrollmentSource =
        mode === "enroll" && attributionConsent
          ? classifyRewardsEnrollmentSource({
              search: window.location.search,
              referrer: document.referrer,
              origin: window.location.origin,
              hasReferralLink: Boolean(referralCode),
            })
          : undefined;

      const result = await sendRequest({
        action: "REQUEST_CODE",
        phone: submittedPhone,
      });

      if (!result.challengeId || !result.expiresAt) {
        throw new Error(
          t(
            "No se pudo iniciar la verificación.",
            "We couldn't start verification.",
          ),
        );
      }

      setChallenge({
        challengeId: result.challengeId,
        phone: submittedPhone,
        expiresAt: result.expiresAt,
        enrollmentSource,
      });

      setCode("");
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : t("No se pudo enviar el código.", "We couldn't send your code."),
      );
    } finally {
      setLoading(false);
    }
  }

  async function verifyCode() {
    if (loading || !challenge) return;
    if (mode === "enroll" && !enrollmentAvailable) return;

    if (!/^\d{6}$/.test(code)) {
      setError(
        t(
          "Ingresa los 6 dígitos del código.",
          "Enter the six-digit verification code.",
        ),
      );

      return;
    }

    setLoading(true);
    setError("");

    try {
      await sendRequest({
        action: mode === "enroll" ? "ENROLL" : "LOGIN",

        challengeId: challenge.challengeId,
        phone: challenge.phone,
        code,

        ...(mode === "enroll"
          ? {
              name: name.trim(),
              acceptedTerms,
              acceptedPrivacyPolicy,
              whatsappConsent,
              termsVersion,
              privacyPolicyVersion,
              referralCode,
              enrollmentSource: attributionConsent ? challenge.enrollmentSource : undefined,
              enrollmentSourceConsentVersion:
                attributionConsent && challenge.enrollmentSource
                  ? REWARDS_ATTRIBUTION_CONSENT_VERSION
                  : undefined,
            }
          : {}),
      });

      if (onAuthenticated) {
        await onAuthenticated();
      } else {
        window.location.replace("/rewards");
      }
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : t(
              "No se pudo verificar el código.",
              "We couldn't verify your code.",
            ),
      );
    } finally {
      setLoading(false);
    }
  }

  function money(value: number) {
    return "$" + value.toLocaleString(es ? "es-CO" : "en-US") + " COP";
  }

  const showWelcome = enrollmentAvailable && program?.welcomeDiscountEnabled;

  const inputClassName =
    "mt-2 w-full rounded-xl border border-[#D6DDCF] bg-white px-4 py-3 text-base text-neutral-900 outline-none focus:border-[#254F3B] focus:ring-1 focus:ring-[#254F3B] disabled:opacity-60";

  const buttonClassName =
    "min-h-12 w-full rounded-xl bg-[#254F3B] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#1B3D2D] disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div className="space-y-4">
      {/* Promotional benefits */}
      {enrollmentAvailable && program ? (
        <>
          <div
            className={`-mt-4 grid gap-3 ${
              showWelcome ? "grid-cols-2" : "grid-cols-1"
            }`}
          >
            {showWelcome && (
              <article className="rounded-2xl border border-[#D6DDCF] bg-[#F0F2E9] p-3 text-center text-[#254F3B] sm:p-4">
                <GiftIcon />

                <p className="mt-2 font-serif text-4xl">
                  {program.welcomeDiscountPercent}%
                </p>

                <p className="mt-1 text-sm font-semibold">
                  {t("Bienvenida", "Welcome reward")}
                </p>

                <p className="mt-1 text-xs leading-relaxed text-neutral-600">
                  {t("Clientes nuevos elegibles", "Eligible new customers")}
                </p>

                <p className="mt-2 text-xs font-medium">
                  {t("Hasta", "Up to")} {money(program.welcomeMaximumDiscount)}
                </p>

                <p className="mt-2 text-xs leading-relaxed text-neutral-600">
                  {t("Compra mínima", "Minimum purchase")}
                  {": "}
                  {money(program.welcomeMinimumPurchase)}
                </p>

                <p className="mt-1 text-xs text-neutral-600">
                  {program.welcomeValidityDays}{" "}
                  {t("días de vigencia", "days of validity")}
                </p>
              </article>
            )}

            <article className="rounded-2xl border border-[#E6DBC6] bg-[#F3EBDD] p-3 text-center text-[#806330] sm:p-4">
              <SparkleIcon />

              <p className="mt-2 font-serif text-4xl">
                {program.rewardDiscountPercent}%
              </p>

              <p className="mt-1 text-sm font-semibold">
                {t("Fidelidad", "Loyalty reward")}
              </p>

              <p className="mt-1 text-xs leading-relaxed text-neutral-600">
                {t(
                  `Al completar ${program.stampsRequired} sellos`,
                  `Collect ${program.stampsRequired} stamps`,
                )}
              </p>

              <p className="mt-2 text-xs font-medium">
                {t("Hasta", "Up to")} {money(program.rewardMaximumDiscount)}
              </p>

              <p className="mt-2 text-xs leading-relaxed text-neutral-600">
                {t("Compra mínima", "Minimum purchase")}
                {": "}
                {money(program.rewardMinimumPurchase)}
              </p>

              <p className="mt-1 text-xs text-neutral-600">
                {program.rewardValidityDays}{" "}
                {t("días de vigencia", "days of validity")}
              </p>
            </article>
          </div>

          <p className="px-2 text-center text-xs leading-relaxed text-neutral-600">
            {t(
              `Acumula un sello con una compra elegible de ${money(
                program.minimumQualifyingPurchase,
              )} después de descuentos.`,
              `Earn a stamp with an eligible purchase of ${money(
                program.minimumQualifyingPurchase,
              )} after discounts.`,
            )}{" "}
            <Link
              href="/rewards/terminos"
              className="font-medium text-[#254F3B] underline"
            >
              {t(
                "Aplican términos y condiciones.",
                "Terms and conditions apply.",
              )}
            </Link>
          </p>
        </>
      ) : onAuthenticated ? null : (
        <section className="-mt-4 rounded-2xl border border-[#E6DBC6] bg-[#F3EBDD] p-5 text-center text-[#806330]">
          <h2 className="font-serif text-xl">
            {t(
              "Inscripciones temporalmente cerradas",
              "Enrollment temporarily closed",
            )}
          </h2>

          <p className="mt-2 text-sm leading-relaxed">
            {t(
              "Si ya eres miembro, puedes iniciar sesión y consultar tus beneficios existentes.",
              "Existing members can sign in and view their current rewards.",
            )}
          </p>
        </section>
      )}

      {/* Enrollment and login */}
      <section className="rounded-2xl border border-[#D6DDCF] bg-white p-4 shadow-sm sm:p-6">
        {!onAuthenticated && (
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#F0F2E9] p-1">
            <button
              type="button"
              disabled={loading || !enrollmentAvailable}
              aria-pressed={mode === "enroll"}
              onClick={() => changeMode("enroll")}
              className={`min-h-11 rounded-lg px-2 py-2 text-sm font-medium ${
                mode === "enroll" ? "bg-[#254F3B] text-white" : "text-[#254F3B]"
              }`}
            >
              {t("Inscribirme", "Join now")}
            </button>

            <button
              type="button"
              disabled={loading}
              aria-pressed={mode === "login"}
              onClick={() => changeMode("login")}
              className={`min-h-11 rounded-lg px-2 py-2 text-sm font-medium ${
                mode === "login" ? "bg-[#254F3B] text-white" : "text-[#254F3B]"
              }`}
            >
              {t("Ya soy miembro", "Sign in")}
            </button>
          </div>
        )}

        {!challenge ? (
          <form
            className="mt-5 space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              void requestCode();
            }}
          >
            <div className="pb-1 text-center">
              <h2 className="font-serif text-2xl text-[#254F3B] sm:text-3xl">
                {mode === "enroll"
                  ? t("Sé parte de TEFF.", "Be part of TEFF.")
                  : t("Bienvenido de nuevo.", "Welcome back.")}
              </h2>

              <p className="mt-2 text-sm text-neutral-600">
                {mode === "enroll"
                  ? t(
                      "Cada visita tiene su recompensa.",
                      "Every visit brings its rewards.",
                    )
                  : t(
                      "Accede a tus recompensas con tu celular.",
                      "Access your rewards with your mobile number.",
                    )}
              </p>
            </div>

            {mode === "enroll" && (
              <label className="block text-sm font-medium">
                {t("Nombre completo", "Full name")}

                <input
                  className={inputClassName}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  autoComplete="name"
                  maxLength={100}
                  placeholder={t("Tu nombre completo", "Your full name")}
                  required
                  disabled={loading}
                />
              </label>
            )}

            <label className="block text-sm font-medium">
              {t("Número de celular", "Mobile number")}

              <input
                className={inputClassName}
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                maxLength={50}
                placeholder="+57 300 000 0000"
                required
                disabled={loading}
              />

              <span className="mt-2 block text-xs leading-relaxed text-neutral-600">
                {t(
                  "Ingresa un número de celular con WhatsApp activo, incluyendo el código de país.",
                  "Enter a mobile number with an active WhatsApp account, including the country code.",
                )}
              </span>
            </label>

            {mode === "enroll" && (
              <div className="space-y-4 border-t border-neutral-100 pt-4">
                <label className="flex items-start gap-3 text-xs leading-relaxed text-neutral-600">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-5 w-5 shrink-0 accent-[#254F3B]"
                    checked={acceptedTerms}
                    onChange={(event) => setAcceptedTerms(event.target.checked)}
                    disabled={loading}
                    required
                  />

                  <span>
                    {t("Acepto los", "I accept the")}{" "}
                    <Link
                      href="/rewards/terminos"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-[#254F3B] underline"
                    >
                      {t(
                        "términos y condiciones",
                        "terms and conditions (Spanish)",
                      )}
                    </Link>{" "}
                    {t("de TEFF Rewards.", "of TEFF Rewards.")}
                  </span>
                </label>

                <label className="flex items-start gap-3 text-xs leading-relaxed text-neutral-600">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-5 w-5 shrink-0 accent-[#254F3B]"
                    checked={acceptedPrivacyPolicy}
                    onChange={(event) =>
                      setAcceptedPrivacyPolicy(event.target.checked)
                    }
                    disabled={loading}
                    required
                  />

                  <span>
                    {t("Acepto la", "I accept the")}{" "}
                    <Link
                      href="/privacidad"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-[#254F3B] underline"
                    >
                      {t(
                        "política de tratamiento de datos personales.",
                        "privacy policy (Spanish).",
                      )}
                    </Link>
                  </span>
                </label>

                <label className="flex items-start gap-3 text-xs leading-relaxed text-neutral-600">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-5 w-5 shrink-0 accent-[#254F3B]"
                    checked={attributionConsent}
                    onChange={(event) => setAttributionConsent(event.target.checked)}
                    disabled={loading}
                  />
                  <span>
                    {t(
                      "Autorizo a Allure Beauty Group S.A.S. (TEFF) a registrar únicamente la categoría de origen de mi inscripción (por ejemplo, recepción, Instagram o tarjeta) para medir sus canales. Es opcional y no afecta mi membresía.",
                      "I authorize Allure Beauty Group S.A.S. (TEFF) to record only my enrollment source category (for example, reception, Instagram or card) to measure its channels. This is optional and does not affect my membership.",
                    )}
                  </span>
                </label>

                <label className="flex items-start gap-3 text-xs leading-relaxed text-neutral-600">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-5 w-5 shrink-0 accent-[#254F3B]"
                    checked={whatsappConsent}
                    onChange={(event) =>
                      setWhatsappConsent(event.target.checked)
                    }
                    disabled={loading}
                  />

                  <span>
                    {t(
                      "Deseo recibir novedades y beneficios por WhatsApp (opcional).",
                      "I would like to receive news and exclusive offers via WhatsApp (optional).",
                    )}
                  </span>
                </label>
              </div>
            )}

            <button
              type="submit"
              className={buttonClassName}
              disabled={loading}
            >
              {loading
                ? t("Enviando código...", "Sending code...")
                : t("Enviar código por WhatsApp", "Send code via WhatsApp")}
            </button>
          </form>
        ) : (
          <form
            className="mt-5 space-y-5"
            onSubmit={(event) => {
              event.preventDefault();
              void verifyCode();
            }}
          >
            <div className="text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#F0F2E9] text-[#254F3B]">
                <ShieldIcon />
              </div>

              <h2 className="mt-3 font-serif text-2xl text-[#254F3B]">
                {t("Verifica tu celular.", "Verify your number.")}
              </h2>

              <p className="mt-2 text-sm text-neutral-600">
                {t(
                  "Ingresa el código de 6 dígitos que recibirás por WhatsApp.",
                  "Enter the six-digit code you will receive via WhatsApp.",
                )}
              </p>
            </div>

            <label className="block text-center text-sm font-medium">
              {t("Código de verificación", "Verification code")}

              <input
                className="mt-3 w-full rounded-xl border border-[#D6DDCF] px-3 py-4 text-center text-3xl font-semibold tracking-[0.35em] text-[#254F3B] outline-none focus:border-[#254F3B]"
                value={code}
                onChange={(event) =>
                  setCode(event.target.value.replace(/\D/g, "").slice(0, 6))
                }
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="000000"
                required
                disabled={loading}
              />
            </label>

            <p className="text-center text-xs text-neutral-600">
              {t(
                "El código tiene una vigencia de 5 minutos.",
                "Your code is valid for 5 minutes.",
              )}
            </p>

            <button
              type="submit"
              className={buttonClassName}
              disabled={loading || code.length !== 6}
            >
              {loading
                ? t("Verificando...", "Verifying...")
                : t("Verificar código", "Verify code")}
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={requestCode}
              className="block min-h-11 w-full text-center text-sm font-medium text-[#254F3B] underline"
            >
              {t("Reenviar por WhatsApp", "Resend via WhatsApp")}
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={() => {
                setChallenge(null);
                setCode("");
                setError("");
              }}
              className="block min-h-11 w-full text-center text-xs text-neutral-600"
            >
              {t("Cambiar número de celular", "Change mobile number")}
            </button>
          </form>
        )}

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"
          >
            {error}
          </div>
        )}

        <div className="mt-4 flex items-center justify-center gap-2 text-[#254F3B]">
          <ShieldIcon />

          <p className="text-xs text-neutral-600">
            {t("Acceso seguro sin contraseña", "Secure, password-free access")}
          </p>
        </div>
      </section>
    </div>
  );
}
