"use client";

import Link from "next/link";
import Image from "next/image";
import { useLanguage } from "@/context/LanguageContext";
import BookingAttributionCapture from "@/components/BookingAttributionCapture";

type Props = {
  rewardsEnabled: boolean;
};

export default function HomeClient({ rewardsEnabled }: Props) {
  const { language } = useLanguage();

  const isSpanish = language === "es";

  return (
    <main
      lang={language}
      className="flex min-h-dvh flex-col bg-[#FAF9F5] text-[#254F3B]"
    >
      <BookingAttributionCapture />

      {/* Top navigation */}
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-5 py-4 sm:px-10 sm:py-6">
        <p className="text-[10px] font-medium tracking-[0.18em] sm:text-xs">
          MEDELLÍN · EL POBLADO
        </p>

        <div className="flex items-center gap-3 text-xs">
          <Link
            href="/"
            prefetch={false}
            lang="es"
            hrefLang="es"
            aria-current={isSpanish ? "page" : undefined}
            className={`transition-colors ${
              isSpanish ? "font-semibold text-[#254F3B]" : "text-neutral-500"
            }`}
          >
            ES
          </Link>

          <span className="text-[#BEAC82]">|</span>

          <Link
            href="/en"
            prefetch={false}
            lang="en"
            hrefLang="en"
            aria-current={!isSpanish ? "page" : undefined}
            className={`transition-colors ${
              !isSpanish ? "font-semibold text-[#254F3B]" : "text-neutral-500"
            }`}
          >
            EN
          </Link>
        </div>
      </header>

      {/* Main brand experience */}
      <section className="flex flex-1 items-center justify-center px-5 py-6 sm:px-7 sm:py-12">
        <div className="flex w-full max-w-[400px] flex-col items-center text-center">
          {/* Brand */}
          <Image
            src="/images/brand/teff-emblem.png"
            alt=""
            width={128}
            height={128}
            priority
            className="mb-2 h-20 w-20 object-contain sm:mb-4 sm:h-32 sm:w-32"
          />

          <p className="pl-[0.22em] text-5xl font-medium tracking-[0.22em] sm:text-7xl">
            TEFF
          </p>

          <p className="mt-2 pl-[0.35em] sm:mt-3 text-[11px] font-medium tracking-[0.35em] text-[#96753E]">
            BEAUTY SALON
          </p>

          <div className="mt-5 h-px w-12 sm:mt-8 bg-[#BEAC82]" />

          {/* Welcome message */}
          <div className="mt-5 sm:mt-8">
            <p className="font-serif text-[28px] leading-tight min-[375px]:text-[32px] sm:text-5xl">
              {isSpanish ? "Más que belleza." : "Beyond beauty."}
            </p>

            <p className="mt-1 font-serif text-[28px] italic leading-tight min-[375px]:text-[32px] sm:text-5xl">
              {isSpanish ? "Una experiencia." : "Beyond expectations."}
            </p>

            <h1 className="mt-3 text-sm leading-relaxed sm:mt-5 text-[#74776F]">
              {isSpanish
                ? "Tu salón de uñas y belleza en El Poblado, Medellín."
                : "Your nail and beauty salon in El Poblado, Medellín."}
            </h1>
          </div>

          {/* Primary and secondary actions */}
          <div className="mt-6 w-full space-y-3 sm:mt-10">
            <Link
              href={isSpanish ? "/book" : "/en/book"}
              className="flex min-h-12 w-full sm:min-h-14 items-center justify-center gap-3 rounded-xl bg-[#254F3B] px-5 py-3 text-sm font-medium sm:py-4 text-white transition-colors hover:bg-[#1B3D2D]"
            >
              <svg
                aria-hidden="true"
                xmlns="http://www.w3.org/2000/svg"
                width="19"
                height="19"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="3" y="5" width="18" height="16" rx="2" />
                <path d="M16 3v4M8 3v4M3 10h18" />
              </svg>

              {isSpanish ? "Reservar mi cita" : "Book my appointment"}
            </Link>

            {rewardsEnabled && (
              <Link
                href="/rewards"
                className="flex min-h-12 w-full sm:min-h-14 items-center justify-center gap-3 rounded-xl border border-[#BEAC82] px-5 py-3 text-sm font-medium sm:py-4 text-[#254F3B] transition-colors hover:bg-[#F0EBDD]"
              >
                <svg
                  aria-hidden="true"
                  xmlns="http://www.w3.org/2000/svg"
                  width="19"
                  height="19"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#96753E"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="3" y="8" width="18" height="4" rx="1" />
                  <path d="M5 12v9h14v-9M12 8v13" />
                  <path d="M12 8H7.5A2.5 2.5 0 1 1 10 5.5L12 8Z" />
                  <path d="M12 8h4.5A2.5 2.5 0 1 0 14 5.5L12 8Z" />
                </svg>

                {isSpanish ? "Mi tarjeta TEFF Rewards" : "My TEFF Rewards card"}
              </Link>
            )}
          </div>

          {/* Services */}
          <p className="mt-6 text-xs sm:mt-9 leading-relaxed tracking-wide text-[#74776F]">
            {(isSpanish
              ? [
                  { name: "Manicure", slug: "manicure" },
                  { name: "Pedicure", slug: "pedicure" },
                  { name: "Uñas acrílicas", slug: "unas-acrilicas" },
                  { name: "Pestañas", slug: "pestanas" },
                  { name: "Cejas", slug: "cejas" },
                  { name: "Estética", slug: "estetica" },
                ]
              : [
                  { name: "Manicure", slug: "manicure" },
                  { name: "Pedicure", slug: "pedicure" },
                  { name: "Acrylic nails", slug: "acrylic-nails" },
                  { name: "Lashes", slug: "lashes" },
                  { name: "Brows", slug: "brows" },
                  { name: "Aesthetics", slug: "facials" },
                ]
            ).map((service, index) => (
              <span key={service.slug}>
                {index > 0 && " · "}
                <Link
                  href={`${isSpanish ? "/servicios" : "/en/services"}/${service.slug}`}
                  prefetch={false}
                  className="underline-offset-4 transition-colors hover:text-[#254F3B] hover:underline focus-visible:underline"
                >
                  {service.name}
                </Link>
              </span>
            ))}
          </p>

          {/* Social and contact links */}
          <div className="mt-5 flex items-center sm:mt-7 justify-center gap-8">
            <a
              href="https://www.instagram.com/teffbeautysalon/"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Instagram"
              className="transition-opacity hover:opacity-60"
            >
              <svg
                aria-hidden="true"
                xmlns="http://www.w3.org/2000/svg"
                width="21"
                height="21"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="3" y="3" width="18" height="18" rx="5" />
                <circle cx="12" cy="12" r="4" />
                <circle cx="17.5" cy="6.5" r="0.7" fill="currentColor" />
              </svg>
            </a>

            <a
              href="https://wa.me/573505894026"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="WhatsApp"
              className="transition-opacity hover:opacity-60"
            >
              <svg
                aria-hidden="true"
                xmlns="http://www.w3.org/2000/svg"
                width="21"
                height="21"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 11.5a9 9 0 0 1-13.5 7.8L3 21l1.7-4.5A9 9 0 1 1 21 11.5Z" />
                <path d="M8 8c0 4 4 8 8 8l1-2-3-1-1 1c-2-1-3-2-4-4l1-1-1-3-1 2Z" />
              </svg>
            </a>

            <a
              href="https://maps.app.goo.gl/TnpxbKc6vdkWo2wo8?g_st=ic"
              target="_blank"
              rel="noopener noreferrer"
              aria-label={isSpanish ? "Ubicación" : "Location"}
              className="transition-opacity hover:opacity-60"
            >
              <svg
                aria-hidden="true"
                xmlns="http://www.w3.org/2000/svg"
                width="21"
                height="21"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z" />
                <circle cx="12" cy="10" r="2.5" />
              </svg>
            </a>
          </div>
        </div>
      </section>

      {/* Signature footer */}
      <footer className="bg-[#254F3B] px-6 py-5 text-center">
        <p className="text-[10px] font-medium tracking-[0.3em] text-[#E8D3A0]">
          {isSpanish
            ? "LA EXCLUSIVIDAD ESTÁ EN LOS DETALLES"
            : "LUXURY IS IN THE DETAILS"}
        </p>

        <div className="mt-3 space-y-1 text-xs text-white/80">
          <p>Cra. 43A #11-73 · El Poblado, Medellín</p>
          <a
            href="https://wa.me/573505894026"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block transition-colors hover:text-white"
          >
            +57 350 589 4026
          </a>
        </div>

        <Link
          href="/privacidad"
          className="mt-3 inline-block text-[10px] text-white/70 transition-colors hover:text-white"
        >
          {isSpanish ? "Política de privacidad" : "Privacy policy"}
        </Link>
      </footer>
    </main>
  );
}
