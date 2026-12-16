import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PublicLanguageProvider } from "@/context/LanguageContext";
import { getServicePage, servicePages } from "@/lib/seo/service-pages";
import { englishServicePages } from "@/lib/seo/service-pages-en";
import { getServiceMetadata } from "@/lib/seo/service-metadata";

import ServiceLandingPage from "../ServiceLandingPage";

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
  const translation = englishServicePages.find(
    (item) => item.spanishSlug === slug,
  );

  if (!service || !translation) {
    notFound();
  }

  return getServiceMetadata(service, "es", service.slug, translation.slug);
}

export default async function SpanishServicePage({ params }: Props) {
  const { slug } = await params;
  const service = getServicePage(slug);
  const translation = englishServicePages.find(
    (item) => item.spanishSlug === slug,
  );

  if (!service || !translation) {
    notFound();
  }

  return (
    <PublicLanguageProvider language="es">
      <ServiceLandingPage
        service={service}
        relatedServices={servicePages.filter(
          (item) => item.slug !== service.slug,
        )}
        language="es"
        alternateHref={`/en/services/${translation.slug}`}
      />
    </PublicLanguageProvider>
  );
}
