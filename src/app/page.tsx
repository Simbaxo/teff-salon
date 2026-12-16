import type { Metadata } from "next";
import PublicHome from "./PublicHome";
import { PublicLanguageProvider } from "@/context/LanguageContext";

export const metadata: Metadata = {
  title: {
    absolute: "Salón de belleza en El Poblado, Medellín | TEFF",
  },
  description:
    "Descubre TEFF Beauty Salon en El Poblado, Medellín. Manicure, pedicure, uñas acrílicas, pestañas, cejas y estética. Reserva tu cita online.",
  alternates: {
    canonical: "/",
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
      "Tu destino de belleza en El Poblado. Descubre nuestros servicios y reserva tu cita online.",
    url: "/",
    siteName: "TEFF Beauty Salon",
    locale: "es_CO",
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

export default function HomePage() {
  return (
    <PublicLanguageProvider language="es">
      <PublicHome language="es" />
    </PublicLanguageProvider>
  );
}
