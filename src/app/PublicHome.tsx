import HomeClient from "./HomeClient";

import { isLoyaltyAuthEnabled } from "@/lib/loyalty/auth-enabled";
import { getConfiguredLoyaltyLegalVersions } from "@/lib/loyalty/legal-documents";

export default function PublicHome({ language }: { language: "es" | "en" }) {
  const rewardsEnabled =
    isLoyaltyAuthEnabled() && getConfiguredLoyaltyLegalVersions() !== null;

  const businessSchema = {
    "@context": "https://schema.org",
    "@type": "BeautySalon",
    "@id": "https://teffbeauty.com/#business",
    name: "TEFF Beauty Salon",
    url: "https://teffbeauty.com/",
    logo: "https://teffbeauty.com/images/brand/teff-emblem.png",
    image: "https://teffbeauty.com/images/brand/teff-nail-art.jpg",
    telephone: "+573505894026",
    priceRange: "$$",
    geo: {
      "@type": "GeoCoordinates",
      latitude: 6.212023,
      longitude: -75.5703099,
    },
    hasMap: "https://maps.app.goo.gl/TnpxbKc6vdkWo2wo8?g_st=ic",
    openingHoursSpecification: [
      {
        "@type": "OpeningHoursSpecification",
        dayOfWeek: [
          "Monday",
          "Tuesday",
          "Wednesday",
          "Thursday",
          "Friday",
          "Saturday",
        ],
        opens: "10:00",
        closes: "18:30",
      },
      {
        "@type": "OpeningHoursSpecification",
        dayOfWeek: "Sunday",
        opens: "11:00",
        closes: "17:00",
      },
    ],
    description:
      language === "es"
        ? "Salón de belleza especializado en uñas, manicure, pedicure, pestañas, cejas y estética en El Poblado, Medellín."
        : "Beauty salon offering manicures, pedicures, acrylic nails, lashes, brows and facial treatments in El Poblado, Medellín.",
    address: {
      "@type": "PostalAddress",
      streetAddress: "Cra. 43A #11-73",
      addressLocality: "Medellín",
      addressRegion: "Antioquia",
      addressCountry: "CO",
    },
    sameAs: ["https://www.instagram.com/teffbeautysalon/"],
  };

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
