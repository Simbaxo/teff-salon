import type { Metadata } from "next";
import { notFound } from "next/navigation";

import ServiceLandingPage from "@/app/servicios/ServiceLandingPage";
import {
  englishServicePages,
  getEnglishServicePage,
} from "@/lib/seo/service-pages-en";
import { getServiceMetadata } from "@/lib/seo/service-metadata";

type Props = {
  params: Promise<{ slug: string }>;
};

export const dynamicParams = false;

export function generateStaticParams() {
  return englishServicePages.map((service) => ({
    slug: service.slug,
  }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const service = getEnglishServicePage(slug);

  if (!service) {
    notFound();
  }

  return getServiceMetadata(service, "en", service.spanishSlug, service.slug);
}

export default async function EnglishServicePage({ params }: Props) {
  const { slug } = await params;
  const service = getEnglishServicePage(slug);

  if (!service) {
    notFound();
  }

  return (
    <ServiceLandingPage
      service={service}
      relatedServices={englishServicePages.filter(
        (item) => item.slug !== service.slug,
      )}
      language="en"
      alternateHref={`/servicios/${service.spanishSlug}`}
    />
  );
}
