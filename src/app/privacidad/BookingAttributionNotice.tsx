"use client";

import { useLanguage } from "@/context/LanguageContext";
import { BOOKING_ATTRIBUTION_CONSENT_VERSION } from "@/lib/booking/acquisition-channel";

export default function BookingAttributionNotice() {
  const { language } = useLanguage();
  const es = language === "es";

  return (
    <section
      id="origen-reserva"
      lang={language}
      className="scroll-mt-6 bg-[#FAF9F5] px-5 py-10 text-neutral-800 sm:px-8"
    >
      <div className="mx-auto max-w-3xl space-y-4 text-[15px] leading-relaxed">
        <h2 className="font-serif text-2xl text-[#254F3B]">
          {es ? "Origen de las reservas" : "Booking attribution"}
        </h2>

        <p className="text-xs text-neutral-500">
          {es ? "Versión:" : "Version:"} {BOOKING_ATTRIBUTION_CONSENT_VERSION}
        </p>

        <p>
          {es
            ? "Al confirmar una reserva online, autorizas a Allure Beauty Group S.A.S. a asociar el canal de llegada con tu reserva para medir el rendimiento de nuestros canales y mejorar nuestros servicios."
            : "By confirming an online booking, you authorize Allure Beauty Group S.A.S. to associate your booking source with your reservation to measure channel performance and improve our services."}
        </p>

        <p>
          {es
            ? "Para esta medición, almacenamos únicamente una categoría de origen, como Google, Instagram o WhatsApp. No utilizamos cookies de seguimiento ni almacenamos las URL de referencia para esta finalidad."
            : "For this purpose, we store only a source category, such as Google, Instagram or WhatsApp. We do not use tracking cookies or store referral URLs for this purpose."}
        </p>

        <p>
          {es
            ? "Conservamos esta información durante el tiempo necesario para la finalidad indicada. Puedes ejercer tus derechos o solicitar la revocación de la autorización cuando proceda escribiendo a "
            : "We retain this information for as long as necessary for the stated purpose. You may exercise your rights or request withdrawal of authorization where applicable by contacting "}
          <a
            href="mailto:med.allurebeautygroup@gmail.com"
            className="break-words text-[#254F3B] underline"
          >
            med.allurebeautygroup@gmail.com
          </a>
          .
        </p>
      </div>
    </section>
  );
}
