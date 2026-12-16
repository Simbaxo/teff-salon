export type ServicePage = {
  slug: string;
  name: string;
  title: string;
  description: string;
  heading: string;
  introduction: string;
  details: string;
  image: string;
  imageAlt: string;
  options: string[];
};

export const servicePages: ServicePage[] = [
  {
    slug: "manicure",
    name: "Manicure",
    title: "Manicure en El Poblado, Medellín",
    description:
      "Descubre nuestros servicios de manicure tradicional y semipermanente en TEFF Beauty Salon. Reserva tu cita online en El Poblado, Medellín.",
    heading: "Manicure en El Poblado",
    introduction:
      "Un espacio para cuidar tus manos y expresar tu estilo. En TEFF Beauty Salon puedes elegir entre diferentes técnicas de manicure y acabados.",
    details:
      "Desde colores clásicos hasta diseños personalizados, encuentra una opción que se adapte a tus preferencias y a tu rutina.",
    image: "/images/services/manicure.webp",
    imageAlt: "Servicio de manicure",
    options: [
      "Manicure tradicional",
      "Manicure semipermanente",
      "Diseños y acabados para uñas",
    ],
  },
  {
    slug: "pedicure",
    name: "Pedicure",
    title: "Pedicure en El Poblado, Medellín",
    description:
      "Disfruta de un pedicure tradicional o semipermanente en TEFF Beauty Salon, Medellín. Consulta nuestros servicios y reserva tu cita online.",
    heading: "Pedicure en El Poblado",
    introduction:
      "Dedica un momento al cuidado de tus pies y disfruta de una experiencia de belleza en nuestro salón.",
    details:
      "Elige el acabado que prefieras y consulta las opciones disponibles para complementar tu pedicure. También puedes combinar tu cita con servicios de manicure.",
    image: "/images/services/pedicure.webp",
    imageAlt: "Servicio de pedicure",
    options: [
      "Pedicure tradicional",
      "Pedicure semipermanente",
      "Manicure y pedicure",
    ],
  },
  {
    slug: "unas-acrilicas",
    name: "Uñas acrílicas",
    title: "Uñas acrílicas en El Poblado, Medellín",
    description:
      "Descubre los servicios de uñas acrílicas y extensiones en TEFF Beauty Salon, El Poblado. Elige tu estilo y reserva tu cita online.",
    heading: "Uñas acrílicas en Medellín",
    introduction:
      "Personaliza la forma, longitud y diseño de tus uñas con nuestras opciones de extensiones y sistemas de uñas.",
    details:
      "Si buscas un nuevo set o necesitas mantenimiento, consulta el catálogo y selecciona el servicio adecuado para el estado actual de tus uñas.",
    image: "/images/services/acrilico.webp",
    imageAlt: "Diseño de uñas acrílicas",
    options: [
      "Uñas acrílicas",
      "Extensiones de uñas",
      "Mantenimiento y diseños",
    ],
  },
  {
    slug: "pestanas",
    name: "Pestañas",
    title: "Extensiones de pestañas en El Poblado",
    description:
      "Descubre extensiones, retoques y lifting de pestañas en TEFF Beauty Salon, Medellín. Solicita tu cita online.",
    heading: "Pestañas en El Poblado",
    introduction:
      "Realza tu mirada con diferentes opciones de pestañas, desde estilos naturales hasta acabados más definidos.",
    details:
      "Selecciona el servicio que prefieras y solicita tu horario online. Las citas de pestañas están sujetas a confirmación por nuestro equipo.",
    image: "/images/services/lashes-cover.webp",
    imageAlt: "Servicio de belleza para pestañas",
    options: [
      "Extensiones de pestañas",
      "Retoques de pestañas",
      "Lifting de pestañas",
    ],
  },
  {
    slug: "cejas",
    name: "Cejas y depilación",
    title: "Diseño de cejas en El Poblado, Medellín",
    description:
      "Consulta nuestros servicios de cejas, laminado, henna y depilación en TEFF Beauty Salon. Reserva online en El Poblado.",
    heading: "Diseño de cejas en El Poblado",
    introduction:
      "Encuentra opciones para definir y resaltar tus cejas de acuerdo con tus preferencias.",
    details:
      "Nuestro catálogo incluye diferentes servicios de cejas y depilación. Consulta las opciones disponibles antes de reservar tu cita.",
    image: "/images/services/brows.webp",
    imageAlt: "Servicio de diseño de cejas",
    options: ["Laminado de cejas", "Henna", "Depilación"],
  },
  {
    slug: "estetica",
    name: "Estética facial",
    title: "Estética facial en El Poblado, Medellín",
    description:
      "Descubre los servicios de estética y cuidado facial disponibles en TEFF Beauty Salon. Consulta el catálogo y reserva tu cita online.",
    heading: "Estética facial en El Poblado",
    introduction:
      "Regálate un momento de cuidado personal con nuestras opciones de estética facial.",
    details:
      "Consulta los tratamientos disponibles en nuestro catálogo y elige la opción que mejor se adapte a tus preferencias.",
    image: "/images/services/facial.webp",
    imageAlt: "Servicio de estética facial",
    options: [
      "Cuidado facial",
      "Tratamientos estéticos disponibles",
      "Servicios de belleza complementarios",
    ],
  },
];

export function getServicePage(slug: string) {
  return servicePages.find((service) => service.slug === slug);
}
