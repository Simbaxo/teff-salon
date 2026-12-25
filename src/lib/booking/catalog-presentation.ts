// One-line descriptions and menu order for the approved 2027 booking catalog.
// Match both localized names and category: newly created service IDs vary by database.
const menu = [
  ["NAILS","Manicure Esencial","Essential Manicure","Limpieza de uñas y cutículas, sin esmalte.","Nail and cuticle grooming, without polish."],
  ["NAILS","Manicure Tradicional","Classic Manicure","Limpieza, forma y esmalte tradicional.","Nail shaping, grooming and classic polish."],
  ["NAILS","Manicure Semi","Gel Manicure","Manicure con esmaltado semipermanente.","Manicure with long-wear gel polish."],
  ["NAILS","Manicure Spa","Spa Manicure","Exfoliación, hidratación, masaje y esmaltado semi.","Exfoliation, hydration, massage and gel polish."],
  ["NAILS","Manicure Rubber Base","Rubber Base Manicure","Refuerzo flexible de la uña natural con base rubber.","Flexible reinforcement for natural nails with rubber base."],
  ["NAILS","Pedicure Esencial","Essential Pedicure","Limpieza y cuidado de uñas y cutículas, sin esmalte.","Toenail and cuticle care, without polish."],
  ["NAILS","Pedicure Tradicional","Classic Pedicure","Cuidado de pies y esmaltado tradicional.","Foot and nail care with classic polish."],
  ["NAILS","Pedicure Semi","Gel Pedicure","Pedicure con esmaltado semipermanente.","Pedicure with long-wear gel polish."],
  ["NAILS","Pedicure Spa","Spa Pedicure","Exfoliación, mascarilla, masaje y esmaltado semi.","Exfoliation, mask, massage and gel polish."],
  ["NAILS","Manicure Masculino","Men's Manicure","Cuidado de manos y uñas; gel transparente a solicitud.","Hand and nail grooming; clear gel on request."],
  ["NAILS","Pedicure Masculino","Men's Pedicure","Cuidado de pies y uñas; gel transparente a solicitud.","Foot and nail grooming; clear gel on request."],
  ["NAILS","Mantenimiento de Extensiones","Nail Extension Fill","Relleno, nivelación y renovación de extensiones.","Fill, rebalance and refresh existing extensions."],
  ["NAILS","Forrado Acrílico o PolyGel","Acrylic or PolyGel Overlay","Refuerzo sobre la uña natural con acrílico o PolyGel.","Natural nail overlay using acrylic or PolyGel."],
  ["NAILS","Dip Powder","Dip Powder Manicure","Refuerzo y color con técnica de polvo de inmersión.","Nail reinforcement and color using dip powder."],
  ["NAILS","Extensiones Gel X / Soft Gel","Gel X / Soft Gel Extensions","Extensiones de gel suave para longitud y forma.","Soft gel extensions for length and shape."],
  ["NAILS","Acrílico Esculpido","Sculpted Acrylic Extensions","Extensiones esculpidas en acrílico a medida.","Custom sculpted acrylic nail extensions."],
  ["NAILS","PolyGel Esculpido","Sculpted PolyGel Extensions","Extensiones esculpidas con PolyGel.","Custom sculpted PolyGel nail extensions."],
  ["NAILS","Retiro Semi","Gel Polish Removal","Retiro de semi. Cortesía TEFF con nuevo servicio elegible; externo, Rewards con Semi.","Gel removal. Complimentary for TEFF work with eligible service; external, Rewards with gel."],
  ["NAILS","Retiro de Extensiones","Nail Extension Removal","Retiro de extensiones. Cortesía con nuevo servicio elegible si fueron aplicadas en TEFF.","Extension removal. Complimentary with eligible new service if applied at TEFF."],
  ["LASHES","Pestañas Clásicas","Classic Lash Extensions","Extensiones individuales para un acabado natural.","Individual extensions for a natural look."],
  ["LASHES","Efecto Húmedo","Wet Look Lash Extensions","Fibras definidas para un efecto pestañina.","Defined lashes for a mascara-like effect."],
  ["LASHES","Volumen Natural 3D","Natural 3D Volume","Volumen ligero y definido con abanicos 3D.","Light, defined volume with 3D fans."],
  ["LASHES","Efecto Lami U","Lami U Lash Extensions","Fibras tecnológicas con efecto Lami U.","Advanced fibers for a Lami U effect."],
  ["LASHES","Efecto Hawaiano","Hawaiian Lash Extensions","Fibras tecnológicas con efecto hawaiano.","Advanced fibers for a Hawaiian look."],
  ["LASHES","Volumen Híbrido","Hybrid Lash Extensions","Combinación de extensiones clásicas y volumen.","A blend of classic and volume extensions."],
  ["LASHES","Volumen Egipcio / Griego","Egyptian / Greek Volume","Volumen con fibras para un efecto egipcio o griego.","Volume fibers for an Egyptian or Greek look."],
  ["LASHES","Efecto Anime","Anime Lash Extensions","Picos definidos para un efecto anime.","Defined spikes for an anime-inspired look."],
  ["LASHES","Volumen 4D / 5D","4D / 5D Volume Extensions","Abanicos 4D o 5D para mayor densidad.","4D or 5D fans for fuller density."],
  ["LASHES","Efecto Wispy / Kim K","Wispy / Kim K Lash Extensions","Textura y longitudes variadas para un efecto Wispy.","Textured, varied lengths for a wispy look."],
  ["LASHES","Mega Volumen 7D","7D Mega Volume Extensions","Abanicos 7D para un volumen intenso.","7D fans for dramatic volume."],
  ["LASHES","Lifting de Pestañas","Lash Lift","Elevación de pestañas naturales, tinte y nutrición.","Natural lash lift, tint and nourishing treatment."],
  ["LASHES","Retoque Clásico","Classic Lash Fill","Renueva tu set clásico existente.","Refresh your existing classic set."],
  ["LASHES","Retoque Efecto Húmedo","Wet Look Lash Fill","Renueva la definición de tu set efecto húmedo.","Refresh your existing wet look set."],
  ["LASHES","Retoque Volumen Natural 3D","Natural 3D Volume Fill","Restaura el volumen de tu set 3D natural.","Restore your existing natural 3D volume."],
  ["LASHES","Retoque Fibras Tecnológicas (Lami U / Hawaiano)","Advanced Fiber Lash Fill (Lami U / Hawaiian)","Retoque de extensiones Lami U o hawaianas.","Refill for Lami U or Hawaiian extensions."],
  ["LASHES","Retoque Volumen Híbrido","Hybrid Lash Fill","Renueva el equilibrio de tu set híbrido.","Refresh your existing hybrid set."],
  ["LASHES","Retoque Volumen Egipcio / Griego","Egyptian / Greek Volume Fill","Retoque de tu set egipcio o griego.","Refresh your Egyptian or Greek volume set."],
  ["LASHES","Retoque Efecto Anime","Anime Lash Fill","Renueva los picos de tu set anime.","Refresh the spikes in your anime set."],
  ["LASHES","Retoque Volumen 4D / 5D","4D / 5D Volume Fill","Restaura la densidad de tu set 4D o 5D.","Restore the fullness of your 4D or 5D set."],
  ["LASHES","Retoque Efecto Wispy / Kim K","Wispy / Kim K Lash Fill","Renueva la textura de tu set Wispy / Kim K.","Refresh the texture of your Wispy / Kim K set."],
  ["LASHES","Retoque Mega Volumen 7D","7D Mega Volume Fill","Restaura el volumen de tu set 7D.","Restore the volume of your 7D set."],
  ["LASHES","Retiro de Pestañas TEFF","TEFF Lash Extension Removal","Retiro de extensiones TEFF. Sin costo con nuevo set.","Removal of TEFF extensions. Complimentary with a new set."],
  ["LASHES","Retiro de Pestañas de Otro Salón","External Lash Extension Removal","Retiro externo. Cortesía para miembros Rewards con nuevo set, sujeto a evaluación.","External removal. Complimentary for Rewards members with a new set, subject to assessment."],
  ["BROWS","Diseño de Cejas","Eyebrow Shaping","Diseño y depilación para definir tus cejas.","Shaping and waxing to define your brows."],
  ["BROWS","Diseño de Cejas con Henna","Brow Shaping & Henna","Diseño de cejas con henna para realzar su forma.","Brow shaping with henna for added definition."],
  ["BROWS","Laminado de Cejas","Brow Lamination","Laminado, diseño, depilación, tinte compatible y nutrición.","Lamination, shaping, waxing, compatible tint and nourishment."],
  ["BROWS","Depilación de Bozo","Upper Lip Waxing","Depilación del vello del labio superior.","Upper lip hair removal."],
  ["BROWS","Depilación de Nariz","Nose Waxing","Depilación del vello de la nariz.","Nose hair removal."],
  ["BROWS","Depilación de Patillas","Sideburn Waxing","Depilación de la zona de las patillas.","Sideburn hair removal."],
  ["BROWS","Depilación Facial Completa","Full Face Waxing","Cejas, bozo, nariz y patillas en una visita.","Brows, upper lip, nose and sideburns in one visit."],
  ["BROWS","Depilación de Axilas","Underarm Waxing","Depilación de axilas.","Underarm waxing."],
  ["ESTHETICS","Facial Hidratante","Hydrating Facial","Cuidado facial enfocado en hidratación.","A facial focused on hydration."],
  ["ESTHETICS","Facial Glow","Glow Facial","Cuidado facial para una apariencia luminosa.","Facial care for a radiant-looking complexion."],
  ["ESTHETICS","Limpieza Facial Profunda","Deep Cleansing Facial","Limpieza facial intensiva para eliminar impurezas.","Intensive facial cleansing to remove impurities."],
] as const;

type BookingServiceIdentity = {
  category: string;
  nameEs: string;
  nameEn: string;
};

type CatalogLanguage = "es" | "en";

const entries = new Map(menu.map(([category, nameEs, nameEn, es, en], order) => [
  JSON.stringify([category, nameEs, nameEn]), { es, en, order },
]));

function lookup(service: BookingServiceIdentity) {
  return entries.get(JSON.stringify([service.category, service.nameEs, service.nameEn]));
}

export function getBookingServiceDescription(service: BookingServiceIdentity, language: CatalogLanguage): string | undefined {
  return lookup(service)?.[language];
}

export function compareBookingServiceOrder(a: BookingServiceIdentity, b: BookingServiceIdentity): number {
  return (lookup(a)?.order ?? Number.MAX_SAFE_INTEGER) - (lookup(b)?.order ?? Number.MAX_SAFE_INTEGER);
}

export function isNailRepairAddon(addon: { id: number; nameEs: string; nameEn: string }): boolean {
  // Support both the legacy and the renamed catalog until the coordinated cutover.
  return addon.nameEs === "Reparación / Alargamiento de Uña" ||
    addon.nameEs === "Reparación de Uña" ||
    addon.nameEn === "Nail Repair / Extension" ||
    addon.nameEn === "Nail Repair";
}
