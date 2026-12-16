import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import { canManageStaff } from "@/lib/auth-roles";
import { getTeffCurrentMinutes, getTeffToday } from "@/lib/datetime";
import { getActiveRewardsCustomerIds } from "@/lib/loyalty/member-repository";
import { getStaffCustomerVisitCounts } from "@/lib/appointments/staff-visit-counts";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const mode = searchParams.get("mode");

    // The public booking page now uses date-specific availability.
    if (mode === "availability") {
      return Response.json(
        { error: "Use /api/booking/availability with a date." },
        {
          status: 410,
          headers: { "Cache-Control": "no-store" },
        },
      );
    }

    // Detailed appointment data is only available to TEFF staff
    const session = await auth();

    if (!session?.user) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!canManageStaff(session.user.role)) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }

    // Retrieve only the reservation required for a confirmation card.
    if (mode === "confirmation") {
      const rawBookingId = searchParams.get("bookingId");
      const bookingId = Number(rawBookingId);

      const headers = {
        "Cache-Control": "private, no-store",
      };

      if (
        !rawBookingId ||
        !/^\d+$/.test(rawBookingId) ||
        !Number.isSafeInteger(bookingId) ||
        bookingId <= 0 ||
        bookingId > 2_147_483_647
      ) {
        return Response.json(
          { error: "Invalid booking ID" },
          { status: 400, headers },
        );
      }

      const appointments = await prisma.appointment.findMany({
        where: {
          bookingId,
          status: {
            in: [
              "BOOKED",
              "REQUESTED",
              "CHECKED_IN",
              "IN_PROGRESS",
              "COMPLETED",
            ],
          },
        },
        select: {
          id: true,
          bookingId: true,
          date: true,
          startTime: true,
          customer: {
            select: { name: true },
          },
          employee: {
            select: { name: true },
          },
          appointmentServices: {
            select: {
              service: {
                select: {
                  id: true,
                  nameEs: true,
                },
              },
            },
          },
        },
        orderBy: [{ startTime: "asc" }, { id: "asc" }],
      });

      return Response.json(appointments, { headers });
    }

    const isAgenda = mode === "agenda" || mode === "agenda-day";
    const isUpcoming = mode === "upcoming" || mode === "upcoming-list";

    const includeVisitCounts =
      mode === "agenda-day" || mode === "upcoming-list";

    const upcomingDayStart =
      mode === "upcoming-list"
        ? new Date(`${getTeffToday()}T00:00:00.000Z`)
        : null;

    let agendaDayStart: Date | null = null;

    if (mode === "agenda-day") {
      const date = searchParams.get("date");

      if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return Response.json(
          { error: "Invalid date" },
          {
            status: 400,
            headers: { "Cache-Control": "private, no-store" },
          },
        );
      }

      const dayStart = new Date(`${date}T00:00:00.000Z`);

      if (
        Number.isNaN(dayStart.getTime()) ||
        dayStart.toISOString().slice(0, 10) !== date
      ) {
        return Response.json(
          { error: "Invalid date" },
          {
            status: 400,
            headers: { "Cache-Control": "private, no-store" },
          },
        );
      }

      agendaDayStart = dayStart;
    }

    // Staff appointment data
    const appointments = await prisma.appointment.findMany({
      where: {
        ...(agendaDayStart
          ? {
              date: {
                gte: agendaDayStart,
                lt: new Date(agendaDayStart.getTime() + 86_400_000),
              },
            }
          : upcomingDayStart
            ? {
                date: {
                  gte: upcomingDayStart,
                },
              }
            : {}),
        status: {
          in: ["BOOKED", "REQUESTED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED"],
        },
      },

      select: {
        createdAt: true,
        id: true,
        bookingId: true,
        employeeId: true,
        date: true,
        startTime: true,
        duration: true,
        status: true,
        notes: true,
        booking: { select: { notes: true, designPhotoPath: true } },

        customer: {
          select: {
            id: true,
            name: true,
            phone: true,
            email: true,
          },
        },

        employee: {
          select: {
            id: true,
            name: true,
          },
        },

        appointmentServices: {
          select: {
            bookedPrice: true,
            bookedDuration: true,
            service: {
              select: {
                id: true,
                nameEs: true,
                nameEn: true,
                category: true,
              },
            },
          },
        },

        appointmentAddons: {
          select: {
            bookedPrice: true,
            bookedDuration: true,
            addon: {
              select: {
                id: true,
                nameEs: true,
                nameEn: true,
              },
            },
          },
        },
        // Finalized checkout records linked to this appointment.
        // Staff may view sold services, but not commissions or payroll.
        saleAppointments: {
          select: {
            sale: {
              select: {
                id: true,
                finalTotal: true,
                lineItems: {
                  select: {
                    id: true,
                    itemType: true,
                    itemName: true,
                    unitPrice: true,
                    employeeId: true,
                    appointmentId: true,
                    parentLineItemId: true,
                  },
                  orderBy: {
                    id: "asc",
                  },
                },
                saleAppointments: {
                  select: {
                    appointment: {
                      select: {
                        id: true,
                        customerId: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },

      orderBy: {
        date: "asc",
      },
    });

    const rewardsCustomerIds = new Set<number>();

    if (isUpcoming || isAgenda) {
      const today = getTeffToday();
      const currentMinutes = getTeffCurrentMinutes();

      const badgeCustomerIds = appointments
        .filter((appointment) => {
          if (appointment.status === "COMPLETED") return false;
          if (isAgenda) return true;

          const date = appointment.date.toISOString().slice(0, 10);

          if (date !== today) return date > today;

          const [hours, minutes] = appointment.startTime
            .slice(0, 5)
            .split(":")
            .map(Number);

          return hours * 60 + minutes > currentMinutes;
        })
        .map((appointment) => appointment.customer.id);

      try {
        const activeIds = await getActiveRewardsCustomerIds(
          prisma,
          badgeCustomerIds,
        );

        for (const id of activeIds) {
          rewardsCustomerIds.add(id);
        }
      } catch {
        console.error("Unable to load staff Rewards badges.");
      }
    }

    const completedVisitCounts = includeVisitCounts
      ? await getStaffCustomerVisitCounts(
          prisma,
          appointments.map((appointment) => appointment.customer.id),
        )
      : new Map<number, number>();

    return Response.json(
      appointments.map(({ booking, ...appointment }) => ({
        ...appointment,
        hasDesignPhoto: Boolean(booking?.designPhotoPath),
        ...(includeVisitCounts
          ? {
              completedVisits:
                completedVisitCounts.get(appointment.customer.id) ?? 0,
            }
          : {}),
        ...(isUpcoming || isAgenda
          ? {
              isRewardsMember: rewardsCustomerIds.has(appointment.customer.id),
            }
          : {}),
        bookingDetailsCount:
          Number(Boolean(booking?.notes?.trim() || appointment.notes?.trim())) +
          Number(Boolean(booking?.designPhotoPath)),
      })),
      {
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  } catch (error) {
    console.error("Failed to load appointments:", error);

    return Response.json(
      { error: "Unable to load appointments" },
      { status: 500 },
    );
  }
}
