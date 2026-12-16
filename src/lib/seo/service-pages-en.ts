import { getServicePage, type ServicePage } from "./service-pages";

type EnglishTranslation = Omit<ServicePage, "image"> & {
  spanishSlug: string;
};

const translations: EnglishTranslation[] = [
  {
    spanishSlug: "manicure",
    slug: "manicure",
    name: "Manicures",
    title: "Manicures in El Poblado, Medellín",
    description:
      "Enjoy traditional and gel manicures at TEFF Beauty Salon in El Poblado, Medellín. Explore our nail services and book online.",
    heading: "Manicures in El Poblado",
    introduction:
      "Take a moment to care for your hands and express your personal style with our manicure services.",
    details:
      "From classic colors to personalized nail designs, explore different finishes that suit your preferences and everyday routine.",
    imageAlt: "Manicure service",
    options: [
      "Traditional manicures",
      "Gel manicures",
      "Nail art and finishes",
    ],
  },
  {
    spanishSlug: "pedicure",
    slug: "pedicure",
    name: "Pedicures",
    title: "Pedicures in El Poblado, Medellín",
    description:
      "Discover traditional and gel pedicures at TEFF Beauty Salon in Medellín. Explore available services and book your appointment online.",
    heading: "Pedicures in El Poblado",
    introduction:
      "Take some time for yourself and enjoy a relaxing beauty experience focused on the care of your feet.",
    details:
      "Choose your preferred finish and explore available services to complement your pedicure, including manicure and pedicure combinations.",
    imageAlt: "Pedicure service",
    options: [
      "Traditional pedicures",
      "Gel pedicures",
      "Manicure and pedicure",
    ],
  },
  {
    spanishSlug: "unas-acrilicas",
    slug: "acrylic-nails",
    name: "Acrylic nails",
    title: "Acrylic Nails in El Poblado, Medellín",
    description:
      "Explore acrylic nails and nail extensions at TEFF Beauty Salon in El Poblado, Medellín. Choose your style and book online.",
    heading: "Acrylic nails in Medellín",
    introduction:
      "Personalize your nail shape, length and design with our acrylic and nail extension services.",
    details:
      "Whether you are looking for a new set or maintenance, explore our service catalog to choose the right option for your nails.",
    imageAlt: "Acrylic nail design",
    options: ["Acrylic nails", "Nail extensions", "Maintenance and nail art"],
  },
  {
    spanishSlug: "pestanas",
    slug: "lashes",
    name: "Lashes",
    title: "Lash Extensions in El Poblado, Medellín",
    description:
      "Explore lash extensions, fills and lash lifts at TEFF Beauty Salon in Medellín. Request your appointment online.",
    heading: "Lashes in El Poblado",
    introduction:
      "Enhance your look with lash services ranging from natural styles to more defined finishes.",
    details:
      "Select your preferred service and request an available appointment online. Lash appointments are subject to confirmation by our team.",
    imageAlt: "Eyelash beauty service",
    options: ["Lash extensions", "Lash fills", "Lash lifts"],
  },
  {
    spanishSlug: "cejas",
    slug: "brows",
    name: "Brows and waxing",
    title: "Brow Shaping in El Poblado, Medellín",
    description:
      "Discover brow shaping, brow lamination, henna and waxing at TEFF Beauty Salon in El Poblado. Book online.",
    heading: "Brows in El Poblado",
    introduction:
      "Discover brow services designed to define and enhance your natural features according to your preferences.",
    details:
      "Explore our available brow and waxing services before choosing your appointment.",
    imageAlt: "Eyebrow beauty service",
    options: ["Brow lamination", "Henna", "Waxing"],
  },
  {
    spanishSlug: "estetica",
    slug: "facials",
    name: "Facial treatments",
    title: "Facial Treatments in El Poblado, Medellín",
    description:
      "Explore facial treatments and beauty services at TEFF Beauty Salon in El Poblado, Medellín. View available services and book online.",
    heading: "Facial treatments in El Poblado",
    introduction:
      "Make time for yourself and discover our facial beauty and personal care services.",
    details:
      "Explore the available treatments in our service catalog and choose an option that suits your preferences.",
    imageAlt: "Facial beauty treatment",
    options: [
      "Facial care",
      "Available facial treatments",
      "Complementary beauty services",
    ],
  },
];

export const englishServicePages = translations.map((translation) => {
  const original = getServicePage(translation.spanishSlug);

  if (!original) {
    throw new Error(`Missing Spanish service: ${translation.spanishSlug}`);
  }

  return {
    ...translation,
    image: original.image,
  };
});

export function getEnglishServicePage(slug: string) {
  return englishServicePages.find((service) => service.slug === slug);
}
