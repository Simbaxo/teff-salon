import { prisma } from "@/lib/prisma";
import { isNailRepairAddon } from "@/lib/booking/catalog-presentation";

export async function GET() {
    const addons = await prisma.addon.findMany({
        where: {
            active: true,
        },
        orderBy: {
            id: "asc",
        },
    });

    // Display Nail Repair first while preserving the
    // original order of all other add-ons.
    const sortedAddons = addons.sort(
        (a, b) => Number(isNailRepairAddon(b)) - Number(isNailRepairAddon(a))
    );

    return Response.json(sortedAddons);
}