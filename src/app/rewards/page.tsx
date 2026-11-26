import type { Metadata } from "next";
import Link from "next/link";

import RewardsAuthForm from "./RewardsAuthForm";

import { isLoyaltyAuthEnabled } from "@/lib/loyalty/auth-enabled";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "TEFF Rewards",
  description:
    "Acumula sellos y disfruta beneficios exclusivos con TEFF Rewards.",
};

export default function RewardsPage() {
  const enabled = isLoyaltyAuthEnabled();

  const termsVersion = process.env.TEFF_LOYALTY_TERMS_VERSION ?? "";

  const privacyPolicyVersion = process.env.TEFF_LOYALTY_PRIVACY_VERSION ?? "";

  const enrollmentAvailable =
    enabled && Boolean(termsVersion) && Boolean(privacyPolicyVersion);

  return (
    <main lang="es" className="min-h-screen bg-[#FAF9F5] text-neutral-900">
      <header className="bg-[#254F3B] px-6 pb-10 pt-8 text-center">
        <Link href="/" className="text-xs text-white/80 hover:text-white">
          ← Volver a TEFF
        </Link>

        <p className="mt-8 text-xs tracking-[0.35em] text-[#E8D3A0]">
          BEAUTY & LOYALTY
        </p>

        <h1 className="mt-3 text-5xl font-semibold tracking-[0.2em] text-[#E8D3A0]">
          TEFF
        </h1>

        <p className="mt-2 text-xl tracking-[0.3em] text-white">REWARDS</p>

        <p className="mt-5 text-sm text-[#E8D3A0]">
          Tu belleza merece recompensas.
        </p>
      </header>

      <div className="mx-auto max-w-lg px-5 pb-12">
        {enrollmentAvailable ? (
          <RewardsAuthForm
            termsVersion={termsVersion}
            privacyPolicyVersion={privacyPolicyVersion}
          />
        ) : (
          <section className="mt-8 rounded-2xl border border-[#D6DDCF] bg-white p-6 text-center">
            <p className="text-3xl">✧</p>

            <h2 className="mt-3 text-xl font-semibold text-[#254F3B]">
              Muy pronto
            </h2>

            <p className="mt-3 text-sm leading-relaxed text-neutral-600">
              Estamos preparando una experiencia exclusiva para premiar tu
              fidelidad.
            </p>

            <Link
              href="/book"
              className="mt-6 block rounded-xl bg-[#254F3B] px-5 py-3 text-sm font-semibold text-white"
            >
              Reservar una cita
            </Link>
          </section>
        )}

        <footer className="mt-8 text-center">
          <p className="text-xs text-neutral-500">
            TEFF Beauty Salon · El Poblado, Medellín
          </p>

          <p className="mt-2 text-xs text-neutral-500">
            Una experiencia de belleza que te recompensa.
          </p>
        </footer>
      </div>
    </main>
  );
}
