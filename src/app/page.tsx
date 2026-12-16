import type { Metadata } from "next";
import HomeClient from "./HomeClient";
import { isLoyaltyAuthEnabled } from "@/lib/loyalty/auth-enabled";
import { getConfiguredLoyaltyLegalVersions } from "@/lib/loyalty/legal-documents";

export const metadata: Metadata = {
  title: {
    absolute: "Salón de belleza en El Poblado, Medellín | TEFF",
  },
  description:
    "Descubre TEFF Beauty Salon en El Poblado, Medellín. Manicure, pedicure, uñas acrílicas, pestañas, cejas y estética. Reserva tu cita online.",
  alternates: {
    canonical: "/",
  },
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    title: "TEFF Beauty Salon | El Poblado, Medellín",
    description:
      "Tu destino de belleza en El Poblado. Descubre nuestros servicios y reserva tu cita online.",
    url: "/",
    siteName: "TEFF Beauty Salon",
    locale: "es_CO",
    type: "website",
  },
};

const businessSchema = {
  "@context": "https://schema.org",
  "@type": "BeautySalon",
  "@id": "https://teffbeauty.com/#business",
  name: "TEFF Beauty Salon",
  url: "https://teffbeauty.com/",
  logo: "https://teffbeauty.com/images/brand/teff-emblem.png",
  telephone: "+573505894026",
  description:
    "Salón de belleza especializado en uñas, manicure, pedicure, pestañas, cejas y estética en El Poblado, Medellín.",
  address: {
    "@type": "PostalAddress",
    streetAddress: "Cra. 43A #11-73",
    addressLocality: "Medellín",
    addressRegion: "Antioquia",
    addressCountry: "CO",
  },
  sameAs: ["https://www.instagram.com/teffbeautysalon/"],
};

export const dynamic = "force-dynamic";

export default function HomePage() {
  const rewardsEnabled =
    isLoyaltyAuthEnabled() && getConfiguredLoyaltyLegalVersions() !== null;

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(businessSchema).replace(/</g, "\\u003c"),
        }}
      />
      <HomeClient rewardsEnabled={rewardsEnabled} />
    </>
  );
}
