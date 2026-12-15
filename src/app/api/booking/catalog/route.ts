import { prisma } from "@/lib/prisma";

export async function GET() {
  try {
    // Load catalog information in parallel.
    const [services, employees, employeeServices, addons, serviceAddons] =
      await Promise.all([
        prisma.service.findMany({
          where: { active: true },
          select: {
            id: true,
            nameEs: true,
            nameEn: true,
            category: true,
            price: true,
            estimatedDuration: true,
            requiresApproval: true,
            active: true,
          },
          orderBy: { id: "asc" },
        }),

        prisma.employee.findMany({
          where: {
            active: true,
            isBookable: true,
          },
          select: {
            id: true,
            name: true,
            active: true,
          },
          orderBy: { id: "asc" },
        }),

        // Only retrieve assignments relevant to active booking services.
        prisma.employeeService.findMany({
          where: {
            employee: {
              active: true,
              isBookable: true,
            },
            service: { active: true },
          },
          select: {
            employeeId: true,
            serviceId: true,
          },
          orderBy: [{ employeeId: "asc" }, { serviceId: "asc" }],
        }),

        prisma.addon.findMany({
          where: { active: true },
          select: {
            id: true,
            nameEs: true,
            nameEn: true,
            price: true,
            estimatedDuration: true,
            active: true,
          },
          orderBy: { id: "asc" },
        }),

        prisma.serviceAddon.findMany({
          where: {
            service: { active: true },
            addon: { active: true },
          },
          select: {
            serviceId: true,
            addonId: true,
          },
          orderBy: [{ serviceId: "asc" }, { addonId: "asc" }],
        }),
      ]);

    // Preserve Nail Repair as the first add-on.
    const isNailRepair = (addon: (typeof addons)[number]) =>
      addon.nameEs === "Reparación / Alargamiento de Uña" ||
      addon.nameEn === "Nail Repair / Extension";

    addons.sort((a, b) => Number(isNailRepair(b)) - Number(isNailRepair(a)));

    return Response.json(
      {
        services,
        employees,
        employeeServices,
        addons,
        serviceAddons,
      },
      {
        headers: {
          // Reuse the public catalog briefly at Vercel's CDN.
          "Cache-Control": "public, max-age=0, must-revalidate",
          "Vercel-CDN-Cache-Control": "max-age=30",
        },
      },
    );
  } catch (error) {
    console.error(
      "Booking catalog failed:",
      error instanceof Error ? error.name : "Unknown error",
    );

    return Response.json(
      { error: "Unable to load booking catalog." },
      {
        status: 500,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}
