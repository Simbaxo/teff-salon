import type { Metadata } from "next";
import PublicHome from "../PublicHome";

export const metadata: Metadata = {
  title: {
    absolute: "Beauty Salon in El Poblado, Medellín | TEFF",
  },
  description:
    "Discover TEFF Beauty Salon in El Poblado, Medellín. Manicures, pedicures, acrylic nails, lashes, brows and facial treatments. Book your appointment online.",
  alternates: {
    canonical: "/en",
    languages: {
      es: "/",
      en: "/en",
      "x-default": "/",
    },
  },
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    title: "TEFF Beauty Salon | El Poblado, Medellín",
    description:
      "Your beauty destination in El Poblado. Explore our services and book your appointment online.",
    url: "/en",
    siteName: "TEFF Beauty Salon",
    locale: "en_US",
    type: "website",
    images: [
      {
        url: "/opengraph-image.jpg",
        width: 1200,
        height: 630,
        alt: "TEFF Beauty Salon · Nail art · El Poblado, Medellín",
      },
    ],
  },
};

export const dynamic = "force-dynamic";

export default function EnglishHomePage() {
  return <PublicHome language="en" />;
}
