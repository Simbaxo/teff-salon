import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { canAccessStaff } from "@/lib/auth-roles";
import InternalHeader from "@/components/InternalHeader";
import UpcomingAppointmentsClient from "./UpcomingAppointmentsClient";

export default async function UpcomingAppointmentsPage() {
  const session = await auth();

  if (!session?.user || !canAccessStaff(session.user.role)) {
    redirect("/login");
  }

  const employees = await prisma.employee.findMany({
    where: {
      active: true,
      isBookable: true,
    },
    select: {
      id: true,
      name: true,
      employeeServices: {
        select: {
          serviceId: true,
        },
      },
    },
    orderBy: {
      name: "asc",
    },
  });

  return (
    <main className="min-h-screen bg-neutral-100 px-4 py-5 text-neutral-900 sm:p-6">
      <div className="mx-auto max-w-7xl">
        {/* Shared TEFF navigation */}
        <InternalHeader
          userRole={session.user.role}
          userName={session.user.name ?? "Usuario"}
        />

        {/* Return to the daily agenda */}
        <Link
          href="/staff"
          className="mt-5 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#1F5A43] hover:text-[#174632]"
        >
          <ArrowLeft size={18} />
          Volver a la agenda
        </Link>

        {/* Page heading */}
        <section className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#1F5A43]">
              TEFF Staff
            </p>

            <h1 className="mt-1 text-3xl font-bold tracking-tight text-neutral-900 sm:text-4xl">
              Próximas citas
            </h1>
          </div>

          {(session.user.role === "OWNER" ||
            session.user.role === "RECEPTIONIST") && (
            <Link
              href="/staff?newBooking=true"
              className="inline-flex min-h-12 items-center justify-center rounded-xl bg-[#1F5A43] px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-[#174632]"
            >
              + Nueva cita
            </Link>
          )}
        </section>

        <UpcomingAppointmentsClient
          isOwner={session.user.role === "OWNER"}
          employees={employees}
        />
      </div>
    </main>
  );
}
