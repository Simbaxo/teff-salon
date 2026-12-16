import type { Metadata } from "next";

import type { ServicePage } from "./service-pages";

export function getServiceMetadata(
  service: ServicePage,
  language: "es" | "en",
  spanishSlug: string,
  englishSlug: string,
): Metadata {
  const spanishUrl = `/servicios/${spanishSlug}`;
  const englishUrl = `/en/services/${englishSlug}`;
  const url = language === "es" ? spanishUrl : englishUrl;

  return {
    title: service.title,
    description: service.description,
    alternates: {
      canonical: url,
      languages: {
        es: spanishUrl,
        en: englishUrl,
        "x-default": spanishUrl,
      },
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
      locale: language === "es" ? "es_CO" : "en_US",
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
