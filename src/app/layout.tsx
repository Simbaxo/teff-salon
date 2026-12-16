import type { Metadata } from "next";
import "./globals.css";
import { LanguageProvider } from "@/context/LanguageContext";

export const metadata: Metadata = {
  metadataBase: new URL("https://teffbeauty.com"),
  robots: {
    index: false,
    follow: true,
  },
  title: {
    default: "TEFF Beauty Salon",
    template: "%s | TEFF Beauty Salon",
  },
  description: "Reserva y gestión de citas de TEFF Beauty Salon en Medellín.",
  applicationName: "TEFF Beauty Salon",

  manifest: "/manifest.webmanifest",

  icons: {
    apple: "/apple-touch-icon.png",
  },

  appleWebApp: {
    capable: true,
    title: "TEFF",
    statusBarStyle: "default",
  },

  formatDetection: {
    telephone: false,
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        <LanguageProvider>{children}</LanguageProvider>
      </body>
    </html>
  );
}
