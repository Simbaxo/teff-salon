import { visitsFor } from "@/lib/customers/directory";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import StaffPageClient from "./StaffPageClient";
import { canAccessStaff } from "@/lib/auth-roles";

export default async function StaffPage({
  searchParams,
}: {
  searchParams: Promise<{
    status?: string;
    repeat?: string;
    bookCustomerId?: string | string[];
  }>;
}) {
  const session = await auth();

  if (!session?.user) {
    redirect("/login");
  }

  if (!canAccessStaff(session.user.role)) {
    redirect("/login");
  }

  const { bookCustomerId, repeat, status } = await searchParams;

  const customerId =
    typeof bookCustomerId === "string" && /^\d+$/.test(bookCustomerId)
      ? Number(bookCustomerId)
      : null;

  const customer =
    customerId !== null &&
    Number.isSafeInteger(customerId) &&
    customerId > 0 &&
    customerId <= 2_147_483_647
      ? await prisma.customer.findUnique({
          where: {
            id: customerId,
          },
          select: {
            id: true,
            name: true,
            phone: true,
            email: true,
          },
        })
      : null;

  const items =
    customer && repeat === "1"
      ? (await visitsFor(customer.id))[0]?.items || []
      : [];
  const available = items.length
    ? await prisma.service.findMany({
        where: { id: { in: items.map((i) => i.id || 0) }, active: true },
        select: {
          id: true,
          employeeServices: {
            where: {
              employee: {
                active: true,
                isBookable: true,
                compensationType: "COMMISSION",
              },
            },
            select: { employeeId: true },
          },
        },
      })
    : [];
  const initialServices = items.flatMap((i, index) => {
    if (items.findIndex((item) => item.id === i.id) !== index) return [];
    const options = available.find((s) => s.id === i.id)?.employeeServices;
    return options?.length && i.id
      ? [
          {
            serviceId: i.id,
            employeeId: options.some((e) => e.employeeId === i.employeeId)
              ? i.employeeId
              : null,
          },
        ]
      : [];
  });
  return (
    <StaffPageClient
      initialStatus={
        typeof status === "string" &&
        [
          "REQUESTED",
          "BOOKED",
          "COMPLETED",
          "CHECKED_IN",
          "ACTIVE",
          "IN_PROGRESS",
        ].includes(status)
          ? status
          : ""
      }
      initialServices={initialServices}
      userName={session.user.name ?? "Usuario"}
      userRole={session.user.role}
      initialBookingCustomer={
        customer
          ? {
              kind: "existing",
              ...customer,
            }
          : null
      }
    />
  );
}
