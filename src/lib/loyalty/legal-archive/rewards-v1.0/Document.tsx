import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Términos y condiciones de TEFF Rewards",
};

import LegalDocument from "@/components/legal/LegalDocument";
import EnglishRewardsTerms from "./EnglishRewardsTerms";

const sections = [
  {
    id: "organizador",
    es: "Organizador",
    en: "Program organizer",
  },
  {
    id: "inscripcion",
    es: "Inscripción",
    en: "Enrollment",
  },
  {
    id: "sellos",
    es: "Acumulación de sellos",
    en: "Earning stamps",
  },
  {
    id: "bienvenida",
    es: "Recompensa de bienvenida",
    en: "Welcome reward",
  },
  {
    id: "fidelidad",
    es: "Recompensa por fidelidad",
    en: "Loyalty reward",
  },
  {
    id: "redencion",
    es: "Uso de recompensas",
    en: "Redeeming rewards",
  },
  {
    id: "vigencia",
    es: "Vigencia de los sellos",
    en: "Stamp validity",
  },
  {
    id: "devoluciones",
    es: "Correcciones y devoluciones",
    en: "Corrections and refunds",
  },
  {
    id: "historico",
    es: "Compras anteriores al lanzamiento",
    en: "Purchases before launch",
  },
  {
    id: "seguridad",
    es: "Seguridad y uso adecuado",
    en: "Security and appropriate use",
  },
  {
    id: "cambios",
    es: "Cambios y disponibilidad",
    en: "Changes and availability",
  },
  {
    id: "privacidad",
    es: "Tratamiento de datos personales",
    en: "Personal data processing",
  },
  {
    id: "contacto",
    es: "Atención al cliente",
    en: "Customer service",
  },
];

export default function RewardsTermsPage() {
  return (
    <LegalDocument
      titleEs="Términos y condiciones"
      titleEn="Terms and conditions"
      backHref="/rewards"
      rewards={true}
      sections={sections}
      spanishContent={
        <>
          <div className="space-y-2 rounded-xl border border-[#D6DDCF] bg-white p-4 text-neutral-600">
            <p className="font-semibold text-[#254F3B]">
              Documento en revisión
            </p>

            <p>
              Versión propuesta para el lanzamiento del programa. Los beneficios
              estarán disponibles a partir de su activación oficial.
            </p>

            <p className="text-xs text-neutral-500">
              Versión de prueba: local-test-v1
            </p>
          </div>

          <section id="organizador" className="space-y-3">
            <h2 className="text-xl font-semibold text-[#254F3B]">
              1. Organizador
            </h2>

            <p>
              TEFF Rewards es un programa de fidelización administrado por
              Allure Beauty Group S.A.S., que opera TEFF Beauty Salon, ubicado
              en Cra. 43A #11-73, El Poblado, Medellín, Colombia.
            </p>

            <p>
              El programa reconoce la fidelidad de nuestros clientes mediante
              sellos digitales y recompensas aplicables a servicios elegibles.
            </p>
          </section>

          <section id="inscripcion" className="space-y-3">
            <h2 className="text-xl font-semibold text-[#254F3B]">
              2. Inscripción
            </h2>

            <p>
              La inscripción es gratuita y voluntaria. Para participar, el
              cliente debe registrar y verificar su número de celular, aceptar
              estos términos y autorizar el tratamiento de sus datos personales.
            </p>

            <p>
              Cada cliente podrá tener una única membresía. Los beneficios son
              personales y no transferibles.
            </p>

            <p>
              La autorización para recibir publicidad por WhatsApp es opcional y
              no condiciona la participación en el programa.
            </p>
          </section>

          <section id="sellos" className="space-y-3">
            <h2 className="text-xl font-semibold text-[#254F3B]">
              3. Acumulación de sellos
            </h2>

            <p>
              El cliente acumula un sello digital por cada día en que realice
              una compra elegible de servicios y adicionales por un valor mínimo
              de $60.000 COP, después de aplicar los descuentos
              correspondientes.
            </p>

            <ul className="list-disc space-y-2 pl-5">
              <li>Máximo un sello por cliente por día.</li>

              <li>
                Solo cuentan compras efectivamente realizadas y registradas a
                nombre del cliente.
              </li>

              <li>
                Las propinas, productos de venta al público, tarjetas de regalo
                y cargos ajenos a los servicios elegibles no generan sellos.
              </li>

              <li>
                Las compras con recompensas también podrán generar sellos si el
                valor elegible después del descuento alcanza el mínimo
                requerido.
              </li>
            </ul>
          </section>

          <section id="bienvenida" className="space-y-3">
            <h2 className="text-xl font-semibold text-[#254F3B]">
              4. Recompensa de bienvenida
            </h2>

            <div className="rounded-xl bg-[#F0F2E9] p-5">
              <p className="text-3xl font-bold text-[#254F3B]">
                10% de descuento
              </p>

              <ul className="mt-3 space-y-2">
                <li>Descuento máximo: $20.000 COP.</li>

                <li>
                  Compra mínima elegible: $60.000 COP antes del descuento.
                </li>

                <li>Vigencia: 30 días desde la inscripción al programa.</li>

                <li>
                  Disponible una sola vez para clientes nuevos que cumplan las
                  condiciones de elegibilidad.
                </li>
              </ul>
            </div>

            <p>
              La elegibilidad se determina mediante el historial de compras
              registrado en TEFF Beauty Salon. La creación de una nueva
              membresía no convierte automáticamente a un cliente existente en
              un cliente nuevo.
            </p>

            <p>
              La recompensa de bienvenida debe utilizarse en la primera compra
              de servicios del cliente en TEFF Beauty Salon, siempre que dicha
              compra cumpla el valor mínimo requerido y las demás condiciones de
              la promoción.
            </p>

            <p>
              Si el cliente realiza su primera compra de servicios sin utilizar
              la recompensa, incluso cuando el valor de la compra sea inferior
              al mínimo requerido, no podrá utilizar este beneficio en compras
              posteriores.
            </p>

            <p>
              Cuando existan inconsistencias en el historial de compras o en la
              identificación del cliente, la elegibilidad podrá quedar pendiente
              de revisión por parte de la administración.
            </p>
          </section>

          <section id="fidelidad" className="space-y-3">
            <h2 className="text-xl font-semibold text-[#254F3B]">
              5. Recompensa por fidelidad
            </h2>

            <div className="rounded-xl bg-[#F3EBDD] p-5">
              <p className="text-3xl font-bold text-[#96753E]">
                5 sellos = 20%
              </p>

              <ul className="mt-3 space-y-2">
                <li>Descuento máximo: $40.000 COP.</li>

                <li>
                  Compra mínima elegible: $60.000 COP antes del descuento.
                </li>

                <li>Vigencia: 60 días desde que se genera la recompensa.</li>
              </ul>
            </div>

            <p>
              Cada cinco sellos válidos generan una recompensa. Los sellos
              utilizados para generar una recompensa no podrán utilizarse
              nuevamente.
            </p>

            <p>
              El cliente podrá continuar acumulando sellos y nuevas recompensas
              aunque tenga recompensas anteriores disponibles.
            </p>
          </section>

          <section id="redencion" className="space-y-3">
            <h2 className="text-xl font-semibold text-[#254F3B]">
              6. Uso de recompensas
            </h2>

            <ul className="list-disc space-y-2 pl-5">
              <li>Máximo una recompensa por cliente por día.</li>

              <li>
                Las recompensas no son acumulables con otros descuentos o
                promociones.
              </li>

              <li>
                Se utilizará primero la recompensa disponible más antigua que
                sea elegible para la compra.
              </li>

              <li>
                Los beneficios se aplican al valor de los servicios y
                adicionales elegibles.
              </li>

              <li>
                Las recompensas no son canjeables por dinero ni generan saldo a
                favor.
              </li>

              <li>
                La disponibilidad se verifica al momento de finalizar la compra.
              </li>
            </ul>
          </section>

          <section id="vigencia" className="space-y-3">
            <h2 className="text-xl font-semibold text-[#254F3B]">
              7. Vigencia de los sellos
            </h2>

            <p>
              Los sellos disponibles tienen una vigencia de 365 días contados
              desde la última compra elegible registrada.
            </p>

            <p>
              Cada nueva compra elegible renueva el plazo de inactividad de los
              sellos disponibles. Las recompensas ya generadas conservan su
              propia fecha de vencimiento.
            </p>

            <p>
              Las fechas y horas de vencimiento se calculan conforme a la hora
              oficial de Colombia. Los sellos y recompensas dejan de estar
              disponibles al cumplirse su plazo correspondiente.
            </p>

            <p>
              TEFF podrá generar notificaciones en la tarjeta digital para
              informar sobre sellos acumulados, recompensas obtenidas y
              beneficios próximos a vencer.
            </p>

            <p>
              Los recordatorios por WhatsApp estarán sujetos a la autorización
              voluntaria del cliente y a la disponibilidad del canal de
              comunicación.
            </p>

            <p>
              Los recordatorios son informativos. Su ausencia, retraso o falta
              de lectura no modifica automáticamente las fechas de vencimiento,
              sin perjuicio de los derechos del consumidor establecidos por la
              legislación aplicable.
            </p>
          </section>

          <section id="devoluciones" className="space-y-3">
            <h2 className="text-xl font-semibold text-[#254F3B]">
              8. Correcciones y devoluciones
            </h2>

            <p>
              Cuando una compra sea anulada, corregida o reembolsada, los sellos
              y recompensas asociados podrán ajustarse de acuerdo con el valor
              final elegible de la transacción.
            </p>

            <p>
              Si una devolución afecta una recompensa ya utilizada, TEFF
              revisará el caso de manera individual y respetará los derechos del
              consumidor establecidos por la legislación aplicable.
            </p>
          </section>

          <section id="historico" className="space-y-3">
            <h2 className="text-xl font-semibold text-[#254F3B]">
              9. Compras anteriores al lanzamiento
            </h2>

            <p>
              Como beneficio especial de lanzamiento, podrán reconocerse las
              compras elegibles realizadas durante los 30 días calendario
              anteriores a la fecha oficial de lanzamiento de TEFF Rewards, sin
              incluir el día del lanzamiento.
            </p>

            <p>
              Las compras deberán cumplir el valor mínimo elegible de $60.000
              COP después de descuentos y las demás condiciones de acumulación
              de sellos. Se reconocerá como máximo un sello por cliente por día
              calendario.
            </p>

            <p>
              Para recibir los sellos correspondientes a las compras anteriores,
              el cliente deberá completar su inscripción, verificar su identidad
              y aceptar los términos y la política de tratamiento de datos
              personales dentro de los 90 días siguientes al momento oficial de
              lanzamiento del programa.
            </p>

            <p>
              Una vez vencido este plazo, los créditos históricos que no hayan
              sido reclamados mediante una inscripción válida dejarán de estar
              disponibles.
            </p>

            <p>
              Los sellos históricos reconocidos conservarán la fecha original de
              la compra. Las recompensas que se generen mediante estos sellos
              tendrán una vigencia de 60 días contados desde su emisión.
            </p>

            <p>
              El reconocimiento estará sujeto a la verificación de los
              registros, su correcta atribución al cliente y la revisión de
              posibles anulaciones, devoluciones o inconsistencias. No implica
              la aprobación automática de todas las compras anteriores.
            </p>
          </section>

          <section id="seguridad" className="space-y-3">
            <h2 className="text-xl font-semibold text-[#254F3B]">
              10. Seguridad y uso adecuado
            </h2>

            <p>
              El cliente debe proteger sus códigos de verificación y mantener
              actualizados sus datos de contacto.
            </p>

            <p>
              Los casos de duplicidad, uso indebido o inconsistencias podrán ser
              revisados por la administración. Cualquier restricción deberá
              estar debidamente justificada, respetando los derechos del
              cliente.
            </p>
          </section>

          <section id="cambios" className="space-y-3">
            <h2 className="text-xl font-semibold text-[#254F3B]">
              11. Cambios y disponibilidad
            </h2>

            <p>
              TEFF podrá actualizar las condiciones del programa y comunicar los
              cambios mediante sus canales oficiales antes de su aplicación.
            </p>

            <p>
              Las recompensas previamente otorgadas conservarán sus condiciones
              originales durante su vigencia, sin perjuicio de los ajustes
              justificados por devoluciones, errores o usos indebidos.
            </p>

            <p>
              Si el programa se pausa, no se generarán nuevos beneficios, pero
              las recompensas válidas ya otorgadas podrán utilizarse conforme a
              sus condiciones originales.
            </p>
          </section>

          <section id="privacidad" className="space-y-3">
            <h2 className="text-xl font-semibold text-[#254F3B]">
              12. Tratamiento de datos personales
            </h2>

            <p>
              Los datos personales serán tratados conforme a la Ley 1581 de 2012
              y demás normas aplicables. Consulta nuestra{" "}
              <Link
                href="/privacidad"
                className="font-medium text-[#254F3B] underline"
              >
                política de tratamiento de datos personales
              </Link>
              .
            </p>
          </section>

          <section id="contacto" className="space-y-3">
            <h2 className="text-xl font-semibold text-[#254F3B]">
              13. Atención al cliente
            </h2>

            <p>
              Si tienes dudas sobre tus sellos, recompensas o membresía, puedes
              comunicarte con nosotros:
            </p>

            <div className="space-y-2 rounded-xl border border-[#D6DDCF] bg-white p-5">
              <p className="font-semibold">Allure Beauty Group S.A.S.</p>

              <p>TEFF Beauty Salon</p>

              <p>Cra. 43A #11-73, Medellín, Colombia</p>

              <p>
                <a
                  href="mailto:med.allurebeautygroup@gmail.com"
                  className="text-[#254F3B] underline"
                >
                  med.allurebeautygroup@gmail.com
                </a>
              </p>

              <p>
                <a
                  href="tel:+573505894026"
                  className="text-[#254F3B] underline"
                >
                  +57 350 589 4026
                </a>
              </p>
            </div>
          </section>
        </>
      }
      englishContent={<EnglishRewardsTerms />}
    />
  );
}
