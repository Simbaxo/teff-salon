import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";

import { getServicePage, servicePages } from "@/lib/seo/service-pages";

type Props = {
  params: Promise<{ slug: string }>;
};

export const dynamicParams = false;

export function generateStaticParams() {
  return servicePages.map((service) => ({
    slug: service.slug,
  }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const service = getServicePage(slug);

  if (!service) {
    notFound();
  }

  const url = `/servicios/${service.slug}`;

  return {
    title: service.title,
    description: service.description,
    alternates: {
      canonical: url,
    },
    robots: {
      index: true,
      follow: true,
    },
    openGraph: {
      title: `${service.title} | TEFF Beauty Salon`,
      description: service.description,
      url,
      siteName: "TEFF Beauty Salon",
      locale: "es_CO",
      type: "website",
      images: [
        {
          url: service.image,
          alt: service.imageAlt,
        },
      ],
    },
  };
}

export default async function ServicePage({ params }: Props) {
  const { slug } = await params;
  const service = getServicePage(slug);

  if (!service) {
    notFound();
  }

  const relatedServices = servicePages.filter(
    (item) => item.slug !== service.slug,
  );

  return (
    <main
      lang="es"
      className="flex min-h-dvh flex-col bg-[#FAF9F5] text-[#254F3B]"
    >
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-6 py-6">
        <Link
          href="/"
          prefetch={false}
          className="transition-opacity hover:opacity-70"
        >
          <span className="block text-2xl tracking-[0.22em]">TEFF</span>
          <span className="block text-[9px] tracking-[0.25em] text-[#96753E]">
            BEAUTY SALON
          </span>
        </Link>

        <span className="text-right text-[10px] tracking-widest text-[#74776F]">
          MEDELLÍN · EL POBLADO
        </span>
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
            href="/book"
            prefetch={false}
            className="mt-6 flex min-h-14 w-full items-center justify-center rounded-xl bg-[#254F3B] px-6 py-4 text-sm font-medium text-white transition-colors hover:bg-[#1B3D2D]"
          >
            Reservar mi cita
          </Link>

          <p className="mt-3 text-center text-xs text-neutral-500">
            Consulta precios y disponibilidad al reservar.
          </p>

          <p className="mt-4 text-sm leading-relaxed text-neutral-600">
            {service.details}
          </p>

          <h2 className="mt-7 text-sm font-semibold">Nuestros servicios</h2>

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
        aria-label="Otros servicios de TEFF"
        className="mx-auto w-full max-w-5xl border-t border-[#D6DDCF] px-6 py-7"
      >
        <h2 className="text-center text-sm font-medium">Otros servicios</h2>

        <div className="mt-4 flex flex-wrap justify-center gap-x-5 gap-y-3 text-xs text-[#254F3B]">
          {relatedServices.map((item) => (
            <Link
              key={item.slug}
              href={`/servicios/${item.slug}`}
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
          LA EXCLUSIVIDAD ESTÁ EN LOS DETALLES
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
            Política de privacidad
          </Link>
        </div>
      </footer>
    </main>
  );
}
