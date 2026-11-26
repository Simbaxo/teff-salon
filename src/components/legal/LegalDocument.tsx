"use client";

import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import { useLanguage } from "@/context/LanguageContext";

export type LegalSectionTitle = {
  id: string;
  es: string;
  en: string;
};

type Props = {
  titleEs: string;
  titleEn: string;
  backHref: string;
  sections: LegalSectionTitle[];
  spanishContent: ReactNode;
  englishContent: ReactNode;
  rewards?: boolean;
};

export default function LegalDocument({
  titleEs,
  titleEn,
  backHref,
  sections,
  spanishContent,
  englishContent,
  rewards = false,
}: Props) {
  const { language, setLanguage } = useLanguage();

  const es = language === "es";

  return (
    <main lang={language} className="min-h-dvh bg-[#FAF9F5] text-neutral-800">
      {/* Shared branded header */}
      <header className="bg-[#254F3B] px-5 pb-8 pt-4 text-center sm:px-8 sm:pb-10">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
          <Link
            href={backHref}
            className="text-xs text-white/85 hover:text-white sm:text-sm"
          >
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

        <Image
          src="/images/brand/teff-emblem-gold.png"
          alt=""
          width={72}
          height={72}
          className="mx-auto mt-6 h-16 w-16 object-contain"
        />

        <p className="mt-2 pl-[0.22em] text-3xl tracking-[0.22em] text-[#E8D3A0]">
          TEFF
        </p>

        <p className="mt-1 text-[10px] tracking-[0.3em] text-white">
          {rewards ? "REWARDS" : "BEAUTY SALON"}
        </p>

        <div className="mx-auto mt-5 h-px w-12 bg-[#BEAC82]" />

        <h1 className="mx-auto mt-5 max-w-2xl font-serif text-3xl leading-tight text-[#E8D3A0] sm:text-4xl">
          {es ? titleEs : titleEn}
        </h1>

        <p className="mt-3 text-xs text-white/80">Allure Beauty Group S.A.S.</p>
      </header>

      <div className="mx-auto max-w-3xl space-y-8 px-5 py-8 sm:px-8 sm:py-12">
        {/* Table of contents */}
        <nav
          aria-label={es ? "Contenido" : "Contents"}
          className="rounded-2xl border border-[#D6DDCF] bg-white p-5 sm:p-6"
        >
          <h2 className="font-serif text-2xl text-[#254F3B]">
            {es ? "Contenido" : "Contents"}
          </h2>

          <div className="mt-4 grid gap-1 sm:grid-cols-2">
            {sections.map((section, index) => (
              <a
                key={section.id}
                href={`#${section.id}`}
                className="flex items-baseline gap-3 rounded-lg px-2 py-2 text-sm leading-relaxed text-[#254F3B] hover:bg-[#F0F2E9]"
              >
                <span className="text-xs tabular-nums text-[#806330]">
                  {String(index + 1).padStart(2, "0")}
                </span>

                {es ? section.es : section.en}
              </a>
            ))}
          </div>
        </nav>

        {!es && (
          <p className="rounded-xl border border-[#DDD0B3] bg-[#F3EBDD] p-4 text-sm leading-relaxed text-[#675331]">
            Draft English translation for review. The Spanish document remains
            the reference text.
          </p>
        )}

        {/* Legal content */}
        <article className="space-y-8 break-words text-[15px] leading-relaxed [&_section]:scroll-mt-6 [&_section]:space-y-4 [&_section]:border-b [&_section]:border-[#DDD0B3] [&_section]:pb-7 [&_h2]:font-serif [&_h2]:text-2xl [&_h2]:font-normal [&_h2]:text-[#254F3B] [&_a]:break-words [&_a]:text-[#254F3B]">
          {es ? spanishContent : englishContent}
        </article>

        <Link
          href={backHref}
          className="block rounded-xl bg-[#254F3B] px-5 py-3 text-center text-sm font-medium text-white"
        >
          {es ? "Volver a TEFF" : "Back to TEFF"}
        </Link>
      </div>

      <footer className="bg-[#254F3B] px-5 py-6 text-center">
        <p className="font-serif text-sm italic text-[#E8D3A0]">
          {es
            ? "La exclusividad está en los detalles."
            : "Luxury is in the details."}
        </p>

        <p className="mt-3 text-xs text-white/80">
          TEFF Beauty Salon · Medellín, Colombia
        </p>
      </footer>
    </main>
  );
}
