"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";

import { useLanguage } from "@/context/LanguageContext";
import RewardsPortal from "./RewardsPortal";

import type { PublicRewardsProgram } from "@/lib/loyalty/public-program-config";

type Props = {
  program: PublicRewardsProgram | null;
  memberAccessAvailable: boolean;
  enrollmentAvailable: boolean;
  termsVersion: string;
  privacyPolicyVersion: string;
};

export default function RewardsLayout({
  program,
  memberAccessAvailable,
  enrollmentAvailable,
  termsVersion,
  privacyPolicyVersion,
}: Props) {
  const { language, setLanguage } = useLanguage();

  const es = language === "es";

  const [hasCard, setHasCard] = useState(false);

  return (
    <main lang={language} className="min-h-dvh bg-[#FAF9F5] text-neutral-900">
      <header
        className={`bg-[#254F3B] px-5 pt-4 text-center sm:px-6 ${
          hasCard ? "pb-7" : "pb-8 sm:pb-10"
        }`}
      >
        <div className="mx-auto flex max-w-lg items-center justify-between gap-3">
          <Link href="/" className="text-xs text-white/85 hover:text-white">
            {es ? "← Volver a TEFF" : "← Back to TEFF"}
          </Link>

          <div className="flex items-center gap-3 text-xs">
            <button
              type="button"
              aria-pressed={es}
              onClick={() => setLanguage("es")}
              className={es ? "font-semibold text-[#E8D3A0]" : "text-white/75"}
            >
              ES
            </button>

            <span className="text-[#BEAC82]">|</span>

            <button
              type="button"
              aria-pressed={!es}
              onClick={() => setLanguage("en")}
              className={!es ? "font-semibold text-[#E8D3A0]" : "text-white/75"}
            >
              EN
            </button>
          </div>
        </div>

        {hasCard ? (
          /* Compact authenticated header */
          <div className="mt-5 flex items-center justify-center gap-3">
            <Image
              src="/images/brand/teff-emblem-gold.png"
              alt=""
              width={44}
              height={44}
              className="h-11 w-11 object-contain"
            />

            <div className="text-left">
              <h1 className="text-2xl tracking-[0.2em] text-[#E8D3A0]">TEFF</h1>

              <p className="text-[10px] tracking-[0.25em] text-white">
                REWARDS
              </p>
            </div>
          </div>
        ) : (
          /* Full enrollment header */
          <>
            <Image
              src="/images/brand/teff-emblem-gold.png"
              alt=""
              width={80}
              height={80}
              priority
              className="mx-auto mt-5 h-16 w-16 object-contain sm:h-20 sm:w-20"
            />

            <h1 className="mt-2 pl-[0.22em] text-4xl font-medium tracking-[0.22em] text-[#E8D3A0]">
              TEFF
            </h1>

            <p className="mt-1 pl-[0.3em] text-sm tracking-[0.3em] text-white">
              REWARDS
            </p>

            <p className="mt-4 font-serif text-lg italic text-[#E8D3A0]">
              {es
                ? "Tu fidelidad merece algo especial."
                : "Your loyalty deserves something special."}
            </p>
          </>
        )}
      </header>

      <div className="mx-auto max-w-lg px-4 pb-8 sm:px-5">
        {memberAccessAvailable && program ? (
          <RewardsPortal
            program={program}
            enrollmentAvailable={enrollmentAvailable}
            termsVersion={termsVersion}
            privacyPolicyVersion={privacyPolicyVersion}
            onCardStateChange={setHasCard}
          />
        ) : (
          <section className="mt-6 rounded-2xl border border-[#D6DDCF] bg-white p-6 text-center">
            <p className="text-3xl text-[#96753E]">✧</p>

            <h2 className="mt-3 font-serif text-2xl text-[#254F3B]">
              {es ? "Muy pronto" : "Coming soon"}
            </h2>

            <p className="mt-3 text-sm leading-relaxed text-neutral-600">
              {es
                ? "Estamos preparando una experiencia exclusiva para premiar tu fidelidad."
                : "We're preparing an exclusive experience to reward your loyalty."}
            </p>

            <Link
              href="/book"
              className="mt-6 block rounded-xl bg-[#254F3B] px-5 py-3 text-sm font-semibold text-white"
            >
              {es ? "Reservar una cita" : "Book an appointment"}
            </Link>
          </section>
        )}

        <footer className="mt-8 text-center">
          <p className="text-xs text-neutral-600">
            TEFF Beauty Salon · El Poblado, Medellín
          </p>

          <p className="mt-2 font-serif text-sm italic text-[#96753E]">
            {es
              ? "La exclusividad está en los detalles."
              : "Luxury is in the details."}
          </p>
        </footer>
      </div>
    </main>
  );
}
