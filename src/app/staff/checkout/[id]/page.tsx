import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { canCheckout } from "@/lib/auth-roles";
import { isAttributedCheckoutEnabled } from "@/lib/checkout/is-attributed-checkout-enabled";
import {
  authorizeAttributedCheckoutTest,
  authorizeAttributedFixtureAppointments,
} from "@/lib/checkout/authorize-attributed-test";
import CheckoutEditor from "./CheckoutEditor";

import { isLoyaltyCheckoutEnabled } from "@/lib/checkout/is-loyalty-checkout-enabled";

// Display appointment times in AM/PM format.
function formatTime(time: string) {
  const [hours, minutes] = time.split(":").map(Number);

  const period = hours >= 12 ? "PM" : "AM";
  const displayHour = hours % 12 || 12;

  return `${displayHour}:${minutes.toString().padStart(2, "0")} ${period}`;
}

export default async function CheckoutPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await auth();

  // Checkout is only available to authenticated TEFF staff
  if (!session?.user) {
    redirect("/login");
  }

  // Only OWNER and RECEPTIONIST can access checkout
  if (!canCheckout(session.user.role)) {
    redirect("/staff");
  }

  const { id } = await params;

  // Load the appointment directly from the database.
  // This avoids calling our own API from the server component.
  const appointment = await prisma.appointment.findUnique({
    where: {
      id: Number(id),
    },
    include: {
      customer: true,
      employee: true,
      appointmentServices: {
        include: {
          service: true,
        },
      },
      appointmentAddons: {
        include: {
          addon: true,
        },
      },

      // When this appointment belongs to a multi-service booking,
      // load every appointment block from the same customer visit.
      booking: {
        include: {
          appointments: {
            include: {
              employee: true,
              appointmentServices: {
                include: {
                  service: true,
                },
              },
              appointmentAddons: {
                include: {
                  addon: true,
                },
              },
            },
            orderBy: {
              startTime: "asc",
            },
          },
        },
      },
    },
  });

  // Show an error if the appointment does not exist
  if (!appointment) {
    return (
      <main className="min-h-screen bg-neutral-100 p-6">
        <div className="mx-auto max-w-3xl">
          <h1 className="text-3xl font-bold text-black">
            No se pudo cargar la cita
          </h1>
        </div>
      </main>
    );
  }

  // Cancelled services must not contribute to checkout.
  const visitAppointments = (
    appointment.booking?.appointments ?? [appointment]
  ).filter((item) => item.status !== "CANCELLED");

  if (visitAppointments.length === 0 || appointment.status === "CANCELLED") {
    redirect("/staff");
  }

  // Production uses role-based authorization and a server-side flag.
  // Development remains restricted to the isolated test fixture.
  const attributedCheckoutEnabled =
    isAttributedCheckoutEnabled(session.user.role) ||
    (authorizeAttributedCheckoutTest(session.user) &&
      authorizeAttributedFixtureAppointments(
        visitAppointments.map((item) => item.id),
        visitAppointments,
      ));

  // Load active technicians and their qualified services.
  // Only needed for the isolated attributed-checkout interface.
  const qualifiedTechnicians = attributedCheckoutEnabled
    ? await prisma.employee.findMany({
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
      })
    : [];

  const visitAlreadyCompleted = visitAppointments.some(
    (visitAppointment) => visitAppointment.status === "COMPLETED",
  );
  // Prevent staff from opening an editable checkout for a finished appointment
  if (visitAlreadyCompleted) {
    return (
      <main className="mx-auto max-w-2xl p-6">
        <div className="rounded-xl border border-neutral-200 p-6 text-center">
          <h1 className="text-2xl font-bold">Venta ya registrada ✔︎</h1>

          <p className="mt-2 text-neutral-500">
            Esta cita ya fue finalizada y no puede volver a cobrarse.
          </p>
          {/* Allow staff to navigate away without reopening checkout. */}
          <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
            <a
              href="/staff"
              className="rounded-xl bg-black px-5 py-3 text-sm font-semibold text-white"
            >
              ← Volver a Citas
            </a>

            <a
              href="/receptionist"
              className="rounded-xl border border-neutral-300 px-5 py-3 text-sm font-semibold"
            >
              Ir a Recepción
            </a>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-neutral-100 px-3 py-4 sm:p-6">
      <div className="mx-auto max-w-7xl">
        <h1 className="text-3xl font-bold text-black">Finalizar Servicio</h1>
        <div className="mt-5 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
          <h2 className="text-xl font-bold text-black">
            {appointment.customer.name}
          </h2>

          <p className="mt-1 text-sm text-neutral-600">
            {appointment.customer.phone}
          </p>
        </div>

        <CheckoutEditor
          appointmentId={appointment.id}
          visitAppointments={visitAppointments}
          attributedCheckoutEnabled={attributedCheckoutEnabled}
          loyaltyCheckoutEnabled={isLoyaltyCheckoutEnabled()}
          qualifiedTechnicians={qualifiedTechnicians}
        />
      </div>
    </main>
  );
}
