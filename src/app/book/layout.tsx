import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PublicLanguageProvider } from "@/context/LanguageContext";

export const metadata: Metadata = {
  title: "Reserva tu cita en El Poblado, Medellín",
  description:
    "Agenda tu cita en TEFF Beauty Salon. Elige tu servicio, especialista y horario disponible. Reserva online de forma fácil y rápida.",
  alternates: {
    canonical: "/book",
    languages: {
      es: "/book",
      en: "/en/book",
      "x-default": "/book",
    },
  },
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    title: "Reserva tu cita | TEFF Beauty Salon",
    description:
      "Elige tu servicio de belleza, especialista y horario disponible en El Poblado, Medellín.",
    url: "/book",
    siteName: "TEFF Beauty Salon",
    locale: "es_CO",
    type: "website",
  },
};

export default function BookingLayout({ children }: { children: ReactNode }) {
  return (
    <PublicLanguageProvider language="es">{children}</PublicLanguageProvider>
  );
}
