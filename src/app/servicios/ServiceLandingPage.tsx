import Image from "next/image";
import Link from "next/link";
import BookingAttributionCapture from "@/components/BookingAttributionCapture";

import type { ServicePage } from "@/lib/seo/service-pages";

type Props = {
  service: ServicePage;
  relatedServices: ServicePage[];
  language: "es" | "en";
  alternateHref: string;
};

export default function ServiceLandingPage({
  service,
  relatedServices,
  language,
  alternateHref,
}: Props) {
  const isSpanish = language === "es";
  const homeHref = isSpanish ? "/" : "/en";
  const bookingHref = isSpanish ? "/book" : "/en/book";
  const serviceBase = isSpanish ? "/servicios" : "/en/services";
  const alternateLanguage = isSpanish ? "en" : "es";

  return (
    <main
      lang={language}
      className="flex min-h-dvh flex-col bg-[#FAF9F5] text-[#254F3B]"
    >
      <BookingAttributionCapture />

      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-6 py-6">
        <Link
          href={homeHref}
          prefetch={false}
          className="transition-opacity hover:opacity-70"
        >
          <span className="block text-2xl tracking-[0.22em]">TEFF</span>
          <span className="block text-[9px] tracking-[0.25em] text-[#96753E]">
            BEAUTY SALON
          </span>
        </Link>

        <div className="text-right">
          <p className="text-[10px] tracking-widest text-[#74776F]">
            MEDELLÍN · EL POBLADO
          </p>

          <Link
            href={alternateHref}
            lang={alternateLanguage}
            hrefLang={alternateLanguage}
            prefetch={false}
            className="mt-1 inline-block text-xs text-[#254F3B] underline-offset-4 hover:underline"
          >
            {isSpanish ? "English" : "Español"}
          </Link>
        </div>
      </header>

      <section className="mx-auto grid w-full max-w-5xl flex-1 items-center gap-8 px-6 py-8 md:grid-cols-2 md:gap-12 md:py-12">
        <div className="relative mx-auto aspect-[4/3] w-full max-w-[400px] overflow-hidden rounded-2xl bg-[#F0EBDD] md:aspect-square">
          <Image
            src={service.image}
            alt={service.imageAlt}
            fill
            unoptimized
            loading="eager"
            className="object-cover"
          />
        </div>

        <div>
          <p className="text-xs font-medium uppercase tracking-[0.2em] text-[#96753E]">
            TEFF Beauty Salon
          </p>

          <h1 className="mt-4 font-serif text-4xl leading-tight sm:text-5xl">
            {service.heading}
          </h1>

          <div className="mt-5 h-px w-12 bg-[#BEAC82]" />

          <p className="mt-5 text-base leading-relaxed text-neutral-700">
            {service.introduction}
          </p>

          <Link
            href={bookingHref}
            prefetch={false}
            className="mt-6 flex min-h-14 w-full items-center justify-center rounded-xl bg-[#254F3B] px-6 py-4 text-sm font-medium text-white transition-colors hover:bg-[#1B3D2D]"
          >
            {isSpanish ? "Reservar mi cita" : "Book my appointment"}
          </Link>

          <p className="mt-3 text-center text-xs text-neutral-500">
            {isSpanish
              ? "Consulta precios y disponibilidad al reservar."
              : "View prices and availability when booking."}
          </p>

          <p className="mt-4 text-sm leading-relaxed text-neutral-600">
            {service.details}
          </p>

          <h2 className="mt-7 text-sm font-semibold">
            {isSpanish ? "Nuestros servicios" : "Our services"}
          </h2>

          <ul className="mt-3 space-y-2 text-sm text-neutral-700">
            {service.options.map((option) => (
              <li key={option} className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#96753E]"
                />
                {option}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <nav
        aria-label={
          isSpanish ? "Otros servicios de TEFF" : "Other TEFF services"
        }
        className="mx-auto w-full max-w-5xl border-t border-[#D6DDCF] px-6 py-7"
      >
        <h2 className="text-center text-sm font-medium">
          {isSpanish ? "Otros servicios" : "Other services"}
        </h2>

        <div className="mt-4 flex flex-wrap justify-center gap-x-5 gap-y-3 text-xs text-[#254F3B]">
          {relatedServices.map((item) => (
            <Link
              key={item.slug}
              href={`${serviceBase}/${item.slug}`}
              prefetch={false}
              className="underline-offset-4 hover:underline"
            >
              {item.name}
            </Link>
          ))}
        </div>
      </nav>

      <footer className="bg-[#254F3B] px-6 py-6 text-center">
        <p className="text-[10px] font-medium tracking-[0.25em] text-[#E8D3A0]">
          {isSpanish
            ? "LA EXCLUSIVIDAD ESTÁ EN LOS DETALLES"
            : "EXCLUSIVITY IS IN THE DETAILS"}
        </p>

        <p className="mt-3 text-xs text-white/80">
          Cra. 43A #11-73 · El Poblado, Medellín
        </p>

        <a
          href="https://wa.me/573505894026"
          target="_blank"
          rel="noopener noreferrer"
          className="mt-1 inline-block text-xs text-white/80 hover:text-white"
        >
          +57 350 589 4026
        </a>

        <div className="mt-3">
          <Link
            href="/privacidad"
            prefetch={false}
            className="text-[10px] text-white/70 hover:text-white"
          >
            {isSpanish ? "Política de privacidad" : "Privacy policy"}
          </Link>
        </div>
      </footer>
    </main>
  );
}
