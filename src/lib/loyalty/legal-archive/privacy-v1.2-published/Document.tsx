import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Política de tratamiento de datos personales | TEFF Beauty Salon",
};

import LegalDocument from "@/components/legal/LegalDocument";
import EnglishPrivacyPolicy from "./EnglishPrivacyPolicy";

const sections = [
  {
    id: "responsable",
    es: "Responsable del tratamiento",
    en: "Data controller",
  },
  {
    id: "datos",
    es: "Datos que usamos y para qué",
    en: "Personal data and its purposes",
  },
  {
    id: "google-calendar",
    es: "Integración con Google Calendar",
    en: "Google Calendar integration",
  },
  {
    id: "rewards",
    es: "Programa de fidelización TEFF Rewards",
    en: "TEFF Rewards loyalty program",
  },
  {
    id: "campanas",
    es: "Datos de cumpleaños y referidos",
    en: "Birthday and referral data",
  },
  {
    id: "seguridad",
    es: "Verificación de identidad y seguridad",
    en: "Identity verification and security",
  },
  {
    id: "whatsapp",
    es: "Comunicaciones por WhatsApp",
    en: "WhatsApp communications",
  },
  {
    id: "proveedores",
    es: "Proveedores tecnológicos y seguridad de los datos",
    en: "Technology providers and data security",
  },
  {
    id: "conservacion",
    es: "Conservación y acceso",
    en: "Data retention and access",
  },
  {
    id: "derechos",
    es: "Tus derechos y cómo ejercerlos",
    en: "Your rights",
  },
];

export default function PrivacyPolicyPage() {
  return (
    <LegalDocument
      titleEs="Política de tratamiento de datos personales"
      titleEn="Privacy policy"
      backHref="/"
      rewards={false}
      sections={sections}
      spanishContent={
        <>
          <section id="responsable" className="space-y-2">
            <h2 className="text-xl font-semibold">
              Responsable del tratamiento
            </h2>
            <p>
              Allure Beauty Group S.A.S., que opera TEFF Beauty Salon, es
              responsable del tratamiento de los datos personales descritos en
              esta política. Su domicilio y dirección de contacto es Cra. 43A
              #11-73, El Poblado, Medellín, Colombia.
            </p>
            <p>
              Correo:{" "}
              <a
                className="underline"
                href="mailto:med.allurebeautygroup@gmail.com"
              >
                med.allurebeautygroup@gmail.com
              </a>
              {" · "}
              Teléfono:{" "}
              <a className="underline" href="tel:+573505894026">
                +57 350 589 4026
              </a>
            </p>
          </section>

          <section id="datos" className="space-y-2">
            <h2 className="text-xl font-semibold">
              Datos que usamos y para qué
            </h2>
            <p>
              Tratamos el nombre, los datos de contacto y los datos de la cita
              que proporcionas al reservar. Usamos esta información para
              gestionar reservas, confirmar o cambiar citas, prestar los
              servicios solicitados y responder consultas y reclamos. También
              conservamos los registros asociados a la prestación y el pago del
              servicio cuando corresponde.
            </p>
          </section>

          <section id="google-calendar" className="space-y-2">
            <h2 className="text-xl font-semibold">
              Integración con Google Calendar
            </h2>
            <p>
              Cuando la persona administradora de TEFF autoriza la integración,
              la app usa el permiso de Google Calendar para crear un calendario
              secundario y consultar, crear, actualizar o eliminar eventos en
              él. Allí se sincronizan el nombre del cliente, el servicio, la
              fecha y hora de la cita y la técnica asignada. El calendario se
              comparte con personal autorizado para coordinar la agenda del
              salón.
            </p>
            <p>
              TEFF guarda el identificador del calendario y una credencial de
              actualización cifrada para mantener la sincronización cuando la
              persona administradora no está conectada. Usamos los datos
              obtenidos de Google únicamente para operar esta integración. La
              cuenta que autorizó el acceso puede revocarlo desde{" "}
              <a
                className="underline"
                href="https://myaccount.google.com/connections"
              >
                Conexiones de la Cuenta de Google
              </a>
              . Para solicitar la eliminación de la conexión guardada en TEFF,
              escribe al correo de contacto.
            </p>
          </section>

          <section id="rewards" className="space-y-2">
            <h2 className="text-xl font-semibold">
              Programa de fidelización TEFF Rewards
            </h2>

            <p>
              Cuando decides inscribirte en TEFF Rewards, tratamos tu nombre,
              número de celular, historial de compras, sellos acumulados,
              recompensas, redenciones y registros de consentimiento. Utilizamos
              estos datos para administrar tu membresía, determinar los
              beneficios aplicables, verificar compras elegibles, prevenir
              duplicidades y atender solicitudes relacionadas con el programa.
            </p>

            <p>
              La inscripción es voluntaria y no constituye un requisito para
              reservar citas o contratar los servicios del salón.
            </p>

            <p>
              También tratamos los registros de compras anteriores cuando sea
              necesario para verificar la elegibilidad del cliente para el
              descuento de bienvenida. Las compras anteriores no generan sellos
              ni recompensas retroactivas.
            </p>

            <p>
              Conservamos registros de las notificaciones del programa,
              incluyendo su contenido, fecha de creación, estado de envío,
              entrega y lectura cuando esta información esté disponible. Estos
              registros permiten administrar las comunicaciones, evitar
              duplicidades y atender solicitudes relacionadas con los beneficios
              del programa.
            </p>

            <p>
              Si eliges guardar tu tarjeta en Apple Wallet o Google Wallet, el
              pase incluye tu primer nombre, tus saldos de sellos y
              recompensas y un código QR que abre TEFF Rewards. Utilizamos un
              identificador del pase para mantenerlo actualizado. En Apple
              Wallet, también usamos un identificador del dispositivo y un
              token de notificaciones para enviar actualizaciones del pase.
              Agregar la tarjeta a una billetera digital es opcional.
            </p>
          </section>

          <section id="campanas" className="space-y-3">
            <h2 className="text-xl font-semibold text-[#254F3B]">Datos de cumpleaños y referidos</h2>

            <p>
              Registrar tu cumpleaños es opcional. TEFF guarda únicamente el día y el
              mes para gestionar el beneficio. Puedes editarlo o eliminarlo desde tu
              perfil.
            </p>

            <p>
              Cuando alguien se inscribe con un enlace de invitación, TEFF registra la
              relación entre las membresías y usa los datos de la compra y de las
              devoluciones para gestionar la recompensa. Participar en estas campañas no
              cambia tus preferencias de comunicaciones comerciales por WhatsApp.
            </p>
          </section>

          <section id="seguridad" className="space-y-2">
            <h2 className="text-xl font-semibold">
              Verificación de identidad y seguridad
            </h2>

            <p>
              Para proteger el acceso a tu membresía, utilizamos códigos
              temporales de verificación enviados al número de celular
              registrado. Conservamos registros de verificación, intentos de
              acceso y sesiones de autenticación para proteger tu cuenta y
              prevenir usos no autorizados.
            </p>

            <p>
              Los códigos de verificación y las credenciales de sesión se
              almacenan mediante mecanismos criptográficos y no como texto
              legible.
            </p>

            <p>
              La tarjeta digital utiliza una cookie de autenticación necesaria
              para mantener tu sesión iniciada. Puedes cerrar tu sesión cuando
              lo desees.
            </p>
          </section>

          <section id="whatsapp" className="space-y-2">
            <h2 className="text-xl font-semibold">
              Comunicaciones por WhatsApp
            </h2>

            <p>
              Podemos utilizar tu número de celular para enviar códigos de
              verificación solicitados por ti y comunicaciones necesarias para
              la seguridad y administración de tu cuenta. Estas comunicaciones
              se distinguen de los mensajes publicitarios y promocionales.
            </p>

            <p>
              Los mensajes de bienvenida al programa, recompensas obtenidas,
              recordatorios de vencimiento, promociones y demás comunicaciones
              comerciales por WhatsApp requieren una autorización adicional,
              expresa y voluntaria.
            </p>

            <p>
              No aceptar estas comunicaciones no afecta tu inscripción, la
              acumulación de sellos ni el uso de tus recompensas. Podrás
              consultar tus beneficios y las notificaciones disponibles
              directamente en tu tarjeta digital.
            </p>

            <p>
              Puedes retirar tu autorización en cualquier momento, sin costo,
              desde las preferencias de tu tarjeta digital o mediante nuestros
              canales de atención al cliente. La revocación no afecta la licitud
              del tratamiento realizado anteriormente.
            </p>

            <p>
              Las comunicaciones comerciales se realizarán respetando los
              canales autorizados, los horarios y las demás restricciones
              previstas en la legislación colombiana aplicable.
            </p>
          </section>

          <section id="proveedores" className="space-y-2">
            <h2 className="text-xl font-semibold">
              Proveedores tecnológicos y seguridad de los datos
            </h2>

            <p>
              Para operar TEFF Rewards podemos utilizar proveedores tecnológicos
              de alojamiento, almacenamiento, autenticación y mensajería. El
              acceso a los datos se limita a las finalidades necesarias para
              prestar estos servicios, bajo las obligaciones de protección de
              datos aplicables.
            </p>

            <p>
              Aplicamos medidas técnicas y organizativas para proteger la
              información contra accesos no autorizados, pérdida, alteración o
              divulgación indebida.
            </p>
          </section>

          <section id="conservacion" className="space-y-2">
            <h2 className="text-xl font-semibold">Conservación y acceso</h2>
            <p>
              Conservamos los datos durante el tiempo necesario para las
              finalidades descritas y el cumplimiento de las obligaciones
              legales aplicables. El acceso se limita al personal y a los
              proveedores tecnológicos que lo necesitan para operar la
              plataforma, almacenar los datos o sincronizar la agenda.
            </p>
          </section>

          <section id="derechos" className="space-y-2">
            <h2 className="text-xl font-semibold">
              Tus derechos y cómo ejercerlos
            </h2>
            <p>
              Puedes conocer, actualizar y rectificar tus datos, solicitar
              prueba de la autorización cuando corresponda, preguntar cómo se
              han usado y acceder gratuitamente a ellos. También puedes
              solicitar su supresión o revocar la autorización cuando proceda.
            </p>
            <p>
              Allure Beauty Group S.A.S. atiende las consultas y reclamos en
              med.allurebeautygroup@gmail.com. Indica tu nombre, un medio de
              contacto y qué datos o solicitud quieres que revisemos.
              Atenderemos la solicitud conforme a los plazos de la Ley 1581 de
              2012. Una vez agotado el trámite de consulta o reclamo ante TEFF,
              puedes presentar una queja ante la Superintendencia de Industria y
              Comercio.
            </p>
          </section>
        </>
      }
      englishContent={<EnglishPrivacyPolicy />}
    />
  );
}
