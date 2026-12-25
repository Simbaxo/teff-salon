type ExperienceService = {
  id: number;
  nameEs: string;
  nameEn: string;
  category: string;
  price: number;
  estimatedDuration: number;
  active: boolean;
};

type ExperienceEmployeeService = {
  employeeId: number;
  serviceId: number;
};

type ServiceReference = number | "spa-manicure";

const EXPERIENCES: {
  id: string;
  name: string;
  services: [ServiceReference, ServiceReference];
}[] = [
  { id: "classic", name: "TEFF Classic", services: [4, 5] },
  { id: "signature", name: "TEFF Signature", services: [1, 2] },
  { id: "gentleman", name: "TEFF Gentleman", services: [8, 9] },
  {
    id: "spa",
    name: "TEFF Spa Experience",
    services: ["spa-manicure", 18],
  },
  { id: "luxury", name: "TEFF Luxury", services: [3, 18] },
];

export type BookingExperience = {
  id: string;
  name: string;
  services: ExperienceService[];
  price: number;
  estimatedDuration: number;
};

// Use existing catalog service IDs. Spa Manicure is a new service whose ID
// will be assigned when the 2027 catalog is installed.
export function getBookingExperiences(
  services: ExperienceService[],
  employeeServices: ExperienceEmployeeService[],
): BookingExperience[] {
  const activeNailServices = services.filter(
    (service) => service.active && service.category === "NAILS",
  );
  const experiences: BookingExperience[] = [];

  for (const definition of EXPERIENCES) {
    const includedServices: ExperienceService[] = [];

    for (const reference of definition.services) {
      const matches = activeNailServices.filter((service) =>
        reference === "spa-manicure"
          ? service.nameEs === "Manicure Spa" &&
            service.nameEn === "Spa Manicure"
          : service.id === reference,
      );

      // Never offer an experience if a component is missing or ambiguous.
      if (matches.length !== 1) break;
      includedServices.push(matches[0]);
    }

    if (includedServices.length !== definition.services.length) continue;

    // Preserve the current public booking rule: one nail technician must
    // be qualified for all included services. The API supplies only active,
    // bookable employee-service assignments.
    const firstServiceEmployees = employeeServices.filter(
      ({ serviceId }) => serviceId === includedServices[0].id,
    );
    const hasQualifiedTechnician = firstServiceEmployees.some(
      ({ employeeId }) =>
        includedServices.every((service) =>
          employeeServices.some(
            (assignment) =>
              assignment.employeeId === employeeId &&
              assignment.serviceId === service.id,
          ),
        ),
    );

    if (!hasQualifiedTechnician) continue;

    experiences.push({
      id: definition.id,
      name: definition.name,
      services: includedServices,
      price: includedServices.reduce(
        (total, service) => total + service.price,
        0,
      ),
      estimatedDuration: includedServices.reduce(
        (total, service) => total + service.estimatedDuration,
        0,
      ),
    });
  }

  return experiences;
}

// Experiences are selection shortcuts, not a separate financial line item.
// Preserve unrelated selections and never add a service ID twice.
export function toggleExperienceServices(
  selectedServiceIds: number[],
  experienceServiceIds: number[],
): number[] {
  const allSelected = experienceServiceIds.every((id) =>
    selectedServiceIds.includes(id),
  );

  return allSelected
    ? selectedServiceIds.filter((id) => !experienceServiceIds.includes(id))
    : [...new Set([...selectedServiceIds, ...experienceServiceIds])];
}
