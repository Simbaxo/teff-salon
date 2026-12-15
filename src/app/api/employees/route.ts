import { prisma } from "@/lib/prisma";

export async function GET() {
  const employees = await prisma.employee.findMany({
    where: {
      active: true,
      isBookable: true,
    },

    // Return only the fields required for booking and scheduling.
    select: {
      id: true,
      name: true,
      active: true,
    },

    orderBy: {
      id: "asc",
    },
  });

  return Response.json(employees);
}
