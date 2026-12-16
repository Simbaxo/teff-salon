import type { Metadata } from "next";
import BookingPageClient from "../../book/BookingPageClient";

export const metadata: Metadata = {
  title: "Book Your Appointment in El Poblado, Medellín",
  description:
    "Book your beauty appointment at TEFF Beauty Salon in Medellín. Choose your service, preferred specialist and available time online.",
  alternates: {
    canonical: "/en/book",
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
    title: "Book Your Appointment | TEFF Beauty Salon",
    description:
      "Choose your beauty service, specialist and available appointment time in El Poblado, Medellín.",
    url: "/en/book",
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

export default function EnglishBookPage() {
  return <BookingPageClient />;
}
