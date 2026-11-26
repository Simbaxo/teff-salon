import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import StaffPageClient from "./StaffPageClient";
import { canAccessStaff } from "@/lib/auth-roles";

export default async function StaffPage({
  searchParams,
}: {
  searchParams: Promise<{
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

  const { bookCustomerId } = await searchParams;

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

  return (
    <StaffPageClient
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
