"use client";

import { useState } from "react";
import Link from "next/link";

type Props = {
  termsVersion: string;
  privacyPolicyVersion: string;
};

type AuthMode = "enroll" | "login";

type Challenge = {
  challengeId: string;
  phone: string;
  expiresAt: string;
};

type AuthResult = {
  success: boolean;
  reason?: string;
  message?: string;
  challengeId?: string;
  expiresAt?: string;
  welcomeRewardIssued?: boolean;
};

export default function RewardsAuthForm({
  termsVersion,
  privacyPolicyVersion,
}: Props) {
  const [mode, setMode] = useState<AuthMode>("enroll");

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");

  const [acceptedTerms, setAcceptedTerms] = useState(false);

  const [acceptedPrivacyPolicy, setAcceptedPrivacyPolicy] = useState(false);

  const [whatsappConsent, setWhatsappConsent] = useState(false);

  const [challenge, setChallenge] = useState<Challenge | null>(null);

  const [code, setCode] = useState("");

  const [loading, setLoading] = useState(false);

  const [error, setError] = useState("");

  const [authenticated, setAuthenticated] = useState(false);

  const [welcomeRewardIssued, setWelcomeRewardIssued] = useState(false);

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

    const result = await response.json();

    if (!response.ok || !result.success) {
      throw new Error(result.message || "No se pudo completar la solicitud.");
    }

    return result;
  }

  function changeMode(nextMode: AuthMode) {
    if (loading) {
      return;
    }

    setMode(nextMode);
    setChallenge(null);
    setCode("");
    setError("");
  }

  async function requestCode() {
    if (loading) {
      return;
    }

    if (mode === "enroll") {
      if (name.trim().length < 2) {
        setError("Ingresa tu nombre completo.");
        return;
      }

      if (!acceptedTerms || !acceptedPrivacyPolicy) {
        setError("Debes aceptar los términos y la política de privacidad.");

        return;
      }
    }

    const submittedPhone = phone.trim();

    if (!submittedPhone) {
      setError("Ingresa tu número de celular.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const result = await sendRequest({
        action: "REQUEST_CODE",
        phone: submittedPhone,
      });

      if (!result.challengeId || !result.expiresAt) {
        throw new Error("No se pudo iniciar la verificación.");
      }

      setChallenge({
        challengeId: result.challengeId,
        phone: submittedPhone,
        expiresAt: result.expiresAt,
      });

      setCode("");
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "No se pudo enviar el código.",
      );
    } finally {
      setLoading(false);
    }
  }

  async function verifyCode() {
    if (loading || !challenge) {
      return;
    }

    if (!/^\d{6}$/.test(code)) {
      setError("Ingresa los 6 dígitos del código.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const result = await sendRequest({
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
            }
          : {}),
      });

      setWelcomeRewardIssued(result.welcomeRewardIssued === true);

      // Reload the portal using the authenticated
      // HttpOnly customer session.
      window.location.replace("/rewards");
      setChallenge(null);
      setCode("");
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "No se pudo verificar el código.",
      );
    } finally {
      setLoading(false);
    }
  }

  async function logout() {
    if (loading) {
      return;
    }

    setLoading(true);
    setError("");

    try {
      await sendRequest({
        action: "LOGOUT",
      });

      setAuthenticated(false);
      setWelcomeRewardIssued(false);
      setChallenge(null);
      setCode("");
      setMode("login");
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "No se pudo cerrar la sesión.",
      );
    } finally {
      setLoading(false);
    }
  }

  const inputClassName =
    "mt-2 w-full rounded-xl border border-[#D6DDCF] bg-white px-4 py-3 text-neutral-900 outline-none focus:border-[#254F3B] disabled:opacity-60";

  const buttonClassName =
    "w-full rounded-xl bg-[#254F3B] px-4 py-3.5 text-sm font-semibold text-white transition hover:bg-[#1B3D2D] disabled:cursor-not-allowed disabled:opacity-50";

  if (authenticated) {
    return (
      <section className="mt-6 rounded-2xl border border-[#D6DDCF] bg-white p-6 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#254F3B] text-3xl text-[#E8D3A0]">
          ✓
        </div>

        <h2 className="mt-4 text-2xl font-semibold text-[#254F3B]">
          {mode === "enroll"
            ? "¡Bienvenida a TEFF Rewards!"
            : "¡Qué bueno tenerte de vuelta!"}
        </h2>

        <p className="mt-3 text-sm text-neutral-600">
          Tu sesión se ha iniciado correctamente.
        </p>

        {welcomeRewardIssued && (
          <div className="mt-5 rounded-xl bg-[#F3EBDD] p-5">
            <p className="text-sm font-medium text-[#96753E]">
              REGALO DE BIENVENIDA
            </p>

            <p className="mt-2 text-4xl font-bold text-[#254F3B]">10%</p>

            <p className="mt-2 text-sm text-neutral-600">
              Hasta $20.000 de descuento en una compra elegible. Aplican
              términos y condiciones.
            </p>
          </div>
        )}

        <Link href="/book" className={`mt-6 block ${buttonClassName}`}>
          Reservar mi próxima cita
        </Link>

        <button
          type="button"
          disabled={loading}
          onClick={logout}
          className="mt-5 text-sm text-neutral-500 underline"
        >
          Cerrar sesión
        </button>

        {error && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {error}
          </p>
        )}
      </section>
    );
  }

  return (
    <div className="space-y-5">
      <div className="-mt-5 grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-[#D6DDCF] bg-[#F0F2E9] p-4 text-center shadow-sm">
          <p className="text-2xl">🎁</p>

          <p className="mt-2 text-3xl font-bold text-[#254F3B]">10%</p>

          <p className="mt-2 text-xs leading-relaxed text-[#254F3B]">
            De bienvenida para clientes nuevos elegibles
          </p>
        </div>

        <div className="rounded-2xl border border-[#E6DBC6] bg-[#F3EBDD] p-4 text-center shadow-sm">
          <p className="text-2xl">✧</p>

          <p className="mt-2 text-3xl font-bold text-[#96753E]">20%</p>

          <p className="mt-2 text-xs leading-relaxed text-[#675331]">
            Al completar 5 sellos
          </p>
        </div>
      </div>

      <section className="rounded-2xl border border-[#D6DDCF] bg-white p-5 shadow-sm">
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#F0F2E9] p-1">
          <button
            type="button"
            disabled={loading}
            onClick={() => changeMode("enroll")}
            className={`rounded-lg px-3 py-2.5 text-sm font-semibold ${
              mode === "enroll" ? "bg-[#254F3B] text-white" : "text-[#254F3B]"
            }`}
          >
            Inscribirme
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => changeMode("login")}
            className={`rounded-lg px-3 py-2.5 text-sm font-semibold ${
              mode === "login" ? "bg-[#254F3B] text-white" : "text-[#254F3B]"
            }`}
          >
            Ya soy miembro
          </button>
        </div>

        {!challenge ? (
          <form
            className="mt-6 space-y-5"
            onSubmit={(event) => {
              event.preventDefault();
              void requestCode();
            }}
          >
            <div>
              <h2 className="text-xl font-semibold text-[#254F3B]">
                {mode === "enroll"
                  ? "¡Únete a TEFF Rewards!"
                  : "Ingresa a tu tarjeta"}
              </h2>

              <p className="mt-2 text-sm text-neutral-500">
                {mode === "enroll"
                  ? "Cada visita te acerca a tu próxima recompensa."
                  : "Accede de forma segura con tu celular."}
              </p>
            </div>

            {mode === "enroll" && (
              <label className="block text-sm font-medium">
                Nombre completo
                <input
                  className={inputClassName}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  autoComplete="name"
                  maxLength={100}
                  placeholder="Tu nombre completo"
                  required
                  disabled={loading}
                />
              </label>
            )}

            <label className="block text-sm font-medium">
              Número de celular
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
              <span className="mt-2 block text-xs text-neutral-500">
                Puedes usar un número colombiano o internacional con código de
                país.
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
                    Acepto los{" "}
                    <Link
                      href="/rewards/terminos"
                      target="_blank"
                      className="font-medium text-[#254F3B] underline"
                    >
                      términos y condiciones
                    </Link>{" "}
                    de TEFF Rewards.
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
                    Acepto la{" "}
                    <Link
                      href="/privacidad"
                      target="_blank"
                      className="font-medium text-[#254F3B] underline"
                    >
                      política de tratamiento de datos personales.
                    </Link>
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
                    Deseo recibir novedades y beneficios por WhatsApp
                    (opcional).
                  </span>
                </label>
              </div>
            )}

            <button
              type="submit"
              className={buttonClassName}
              disabled={loading}
            >
              {loading ? "Enviando código..." : "Enviar código de verificación"}
            </button>
          </form>
        ) : (
          <form
            className="mt-6 space-y-5"
            onSubmit={(event) => {
              event.preventDefault();
              void verifyCode();
            }}
          >
            <div className="text-center">
              <p className="text-3xl">🔐</p>

              <h2 className="mt-3 text-xl font-semibold text-[#254F3B]">
                Verifica tu celular
              </h2>

              <p className="mt-2 text-sm text-neutral-600">
                Ingresa el código enviado al número que registraste.
              </p>
            </div>

            <label className="block text-center text-sm font-medium">
              Código de verificación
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

            <p className="text-center text-xs text-neutral-500">
              El código tiene una vigencia de 5 minutos.
            </p>

            <button
              type="submit"
              className={buttonClassName}
              disabled={loading || code.length !== 6}
            >
              {loading ? "Verificando..." : "Verificar código"}
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={requestCode}
              className="block w-full text-center text-sm font-medium text-[#254F3B] underline"
            >
              Reenviar código
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={() => {
                setChallenge(null);
                setCode("");
                setError("");
              }}
              className="block w-full text-center text-xs text-neutral-500"
            >
              Cambiar número de celular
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

        <p className="mt-5 text-center text-xs text-neutral-500">
          🔒 Acceso seguro sin contraseña
        </p>
      </section>
    </div>
  );
}
