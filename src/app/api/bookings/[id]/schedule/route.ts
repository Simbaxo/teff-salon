import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { canManageStaff } from "@/lib/auth-roles";
import { getTeffCurrentMinutes, getTeffToday } from "@/lib/datetime";
import { lockPayrollWeek } from "@/lib/payroll/period-lock";
import { queueGoogleCalendarSync } from "@/lib/google-calendar/queue";
import { triggerGoogleCalendarSync } from "@/lib/google-calendar/trigger-sync";
import {
  queueWhatsAppNotification,
  reconcileReservationWhatsAppSchedule,
} from "@/lib/whatsapp/queue";
import { buildReservationReschedulePlan } from "@/lib/appointments/reservation-reschedule-plan";

function getMonday(date: Date) {
  const monday = new Date(date);
  const offset = (monday.getUTCDay() + 6) % 7;

  monday.setUTCDate(monday.getUTCDate() - offset);

  return monday;
}

function toMinutes(time: string) {
  const [hours, minutes] = time.split(":").map(Number);

  return hours * 60 + minutes;
}

const errors: Record<string, string> = {
  NOT_FOUND: "Reserva no encontrada.",
  INVALID_STATUS:
    "Solo se pueden reprogramar servicios pendientes o reservados.",
  LINKED_SALE: "La reserva contiene servicios que ya fueron cobrados.",
  DIFFERENT_DATES: "Los servicios de esta reserva tienen fechas diferentes.",
  RESERVATION_EXCEEDS_DAY:
    "Los servicios no pueden extenderse hasta el día siguiente.",
  OUTSIDE_HOURS: "Uno o más servicios están fuera del horario habitual.",
  APPOINTMENT: "Uno o más servicios se superponen con otras citas.",
  SCHEDULE_BLOCK: "Una técnica tiene un bloqueo de horario durante la reserva.",
  CHANGED: "La reserva cambió. Actualiza la página e inténtalo nuevamente.",
  INVALID_TIME: "La hora seleccionada no es válida.",
  INVALID_DURATION: "La duración de un servicio no es válida.",
  EMPTY_RESERVATION: "La reserva no contiene servicios.",
  PAST_TIME: "Selecciona una fecha y hora futuras.",
};

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await auth();

  if (!session?.user) {
    return Response.json({ error: "Debes iniciar sesión." }, { status: 401 });
  }

  if (!canManageStaff(session.user.role)) {
    return Response.json(
      { error: "No tienes permisos para modificar esta reserva." },
      { status: 403 },
    );
  }

  const { id } = await context.params;
  const bookingId = Number(id);
  const body = await request.json().catch(() => null);

  const date = body?.date;
  const startTime = body?.startTime;
  const expectedAppointments = body?.expectedAppointments;

  const overrideOverlap = body?.overrideOverlap === true;
  const overrideOutsideHours = body?.overrideOutsideHours === true;

  if (
    !Number.isSafeInteger(bookingId) ||
    bookingId <= 0 ||
    typeof date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    typeof startTime !== "string" ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime) ||
    !Array.isArray(expectedAppointments) ||
    expectedAppointments.length < 2
  ) {
    return Response.json(
      { error: "Datos de reprogramación inválidos." },
      { status: 400 },
    );
  }

  const targetDate = new Date(`${date}T00:00:00.000Z`);

  if (
    Number.isNaN(targetDate.getTime()) ||
    targetDate.toISOString().slice(0, 10) !== date
  ) {
    return Response.json({ error: "Fecha inválida." }, { status: 400 });
  }

  const calendarEnabled =
    process.env.TEFF_GOOGLE_CALENDAR_QUEUE_ENABLED === "true";

  const whatsappEnabled = process.env.TEFF_WHATSAPP_QUEUE_ENABLED === "true";

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const result = await prisma.$transaction(
        async (tx) => {
          // Coordinate with reservation check-in and cancellation.
          await tx.$queryRaw`
            SELECT pg_advisory_xact_lock(
              73423,
              ${bookingId}
            )::text
          `;

          const booking = await tx.booking.findUnique({
            where: { id: bookingId },
            select: {
              id: true,
              date: true,
              whatsappConsentPhone: true,
              appointments: {
                orderBy: [{ startTime: "asc" }, { id: "asc" }],
                select: {
                  id: true,
                  date: true,
                  employeeId: true,
                  startTime: true,
                  duration: true,
                  status: true,
                  saleAppointments: {
                    select: { saleId: true },
                  },
                },
              },
            },
          });

          if (!booking || booking.appointments.length === 0) {
            throw new Error("NOT_FOUND");
          }

          const services = booking.appointments;

          // Reject partial or outdated reservation snapshots.
          if (
            expectedAppointments.length !== services.length ||
            services.some(
              (service) =>
                !expectedAppointments.some(
                  (expected: {
                    id: number;
                    employeeId: number;
                    date: string;
                    startTime: string;
                    duration: number;
                    status: string;
                  }) =>
                    expected?.id === service.id &&
                    expected.employeeId === service.employeeId &&
                    expected.date === service.date.toISOString().slice(0, 10) &&
                    expected.startTime === service.startTime &&
                    expected.duration === service.duration &&
                    expected.status === service.status,
                ),
            )
          ) {
            throw new Error("CHANGED");
          }

          if (
            services.some(
              (service) => !["REQUESTED", "BOOKED"].includes(service.status),
            )
          ) {
            throw new Error("INVALID_STATUS");
          }

          if (services.some((service) => service.saleAppointments.length > 0)) {
            throw new Error("LINKED_SALE");
          }

          if (
            services.some(
              (service) => service.date.getTime() !== booking.date.getTime(),
            )
          ) {
            throw new Error("DIFFERENT_DATES");
          }

          const today = getTeffToday();

          if (
            date < today ||
            (date === today && toMinutes(startTime) <= getTeffCurrentMinutes())
          ) {
            throw new Error("PAST_TIME");
          }

          if (
            booking.date.getTime() === targetDate.getTime() &&
            services[0].startTime === startTime
          ) {
            return {
              bookingId,
              updatedCount: 0,
              syncCalendar: false,
            };
          }

          // Lock both payroll weeks in chronological order.
          const weeks = Array.from(
            new Map(
              [getMonday(booking.date), getMonday(targetDate)].map((week) => [
                week.getTime(),
                week,
              ]),
            ).values(),
          ).sort((a, b) => a.getTime() - b.getTime());

          for (const week of weeks) {
            await lockPayrollWeek(tx, week);
          }

          const plan = buildReservationReschedulePlan(
            services,
            date,
            startTime,
          );

          const employeeIds = [
            ...new Set(services.map((service) => service.employeeId)),
          ];

          const appointmentIds = services.map((service) => service.id);

          const blocks = await tx.employeeScheduleBlock.findMany({
            where: {
              employeeId: { in: employeeIds },
              date: targetDate,
            },
            select: {
              employeeId: true,
              startTime: true,
              endTime: true,
            },
          });

          // Blocked hours can never be overridden.
          for (const service of plan.appointments) {
            const blocked = blocks.some(
              (block) =>
                block.employeeId === service.employeeId &&
                service.startMinutes < toMinutes(block.endTime) &&
                service.endMinutes > toMinutes(block.startTime),
            );

            if (blocked) {
              throw new Error("SCHEDULE_BLOCK");
            }
          }

          if (plan.outsideHours && !overrideOutsideHours) {
            throw new Error("OUTSIDE_HOURS");
          }

          const existing = await tx.appointment.findMany({
            where: {
              employeeId: { in: employeeIds },
              date: targetDate,
              id: { notIn: appointmentIds },
              status: {
                in: ["REQUESTED", "BOOKED", "CHECKED_IN", "IN_PROGRESS"],
              },
            },
            select: {
              employeeId: true,
              startTime: true,
              duration: true,
            },
          });

          for (const service of plan.appointments) {
            const overlap = existing.some((other) => {
              if (other.employeeId !== service.employeeId) {
                return false;
              }

              const otherStart = toMinutes(other.startTime);
              const otherEnd = otherStart + other.duration;

              return (
                service.startMinutes < otherEnd &&
                service.endMinutes > otherStart
              );
            });

            if (overlap && !overrideOverlap) {
              throw new Error("APPOINTMENT");
            }
          }

          // All services have passed validation.
          const updatedBooking = await tx.booking.updateMany({
            where: {
              id: booking.id,
              date: booking.date,
            },
            data: { date: targetDate },
          });

          if (updatedBooking.count !== 1) {
            throw new Error("CHANGED");
          }

          let syncCalendar = false;

          for (const service of plan.appointments) {
            const original = services.find((item) => item.id === service.id);

            if (!original) {
              throw new Error("CHANGED");
            }

            const updated = await tx.appointment.updateMany({
              where: {
                id: original.id,
                bookingId,
                employeeId: original.employeeId,
                date: original.date,
                startTime: original.startTime,
                duration: original.duration,
                status: original.status,
                saleAppointments: { none: {} },
              },
              data: {
                date: targetDate,
                startTime: service.startTime,
              },
            });

            if (updated.count !== 1) {
              throw new Error("CHANGED");
            }

            if (calendarEnabled && original.status === "BOOKED") {
              await queueGoogleCalendarSync(tx, "APPOINTMENT", service.id);

              syncCalendar = true;
            }
          }

          // Reconcile reminders once for the entire reservation.
          if (whatsappEnabled && booking.whatsappConsentPhone) {
            const updatedServices = await tx.appointment.findMany({
              where: { bookingId },
              orderBy: [{ startTime: "asc" }, { id: "asc" }],
              select: {
                id: true,
                date: true,
                startTime: true,
                status: true,
              },
            });

            await reconcileReservationWhatsAppSchedule(
              tx,
              booking,
              updatedServices,
            );

            await tx.whatsAppNotification.updateMany({
              where: {
                bookingId,
                type: "APPOINTMENT_RESCHEDULE",
                status: "PENDING",
              },
              data: { status: "CANCELLED" },
            });

            const firstBooked = updatedServices.find(
              (service) => service.status === "BOOKED",
            );

            if (firstBooked) {
              await queueWhatsAppNotification(tx, {
                appointmentId: firstBooked.id,
                bookingId,
                type: "APPOINTMENT_RESCHEDULE",
                recipientPhone: booking.whatsappConsentPhone,
                appointmentDate: targetDate,
                appointmentTime: firstBooked.startTime,
                scheduledFor: new Date(),
                idempotencyKey: `reservation-reschedule:${bookingId}:${crypto.randomUUID()}`,
              });
            }
          }

          return {
            bookingId,
            updatedCount: services.length,
            syncCalendar,
          };
        },
        {
          isolationLevel: "Serializable",
          timeout: 15000,
        },
      );

      if (result.syncCalendar) {
        triggerGoogleCalendarSync();
      }

      return Response.json({
        success: true,
        bookingId: result.bookingId,
        updatedCount: result.updatedCount,
        date,
        startTime,
      });
    } catch (error) {
      if (error instanceof Error && Object.hasOwn(errors, error.message)) {
        return Response.json(
          {
            error: errors[error.message],
            conflictType: error.message,
          },
          {
            status: error.message === "NOT_FOUND" ? 404 : 409,
          },
        );
      }

      const concurrentChange =
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "P2034";

      if (concurrentChange) {
        if (attempt < 2) continue;

        return Response.json(
          {
            error:
              "La agenda cambió. Actualiza la página e inténtalo nuevamente.",
            conflictType: "CHANGED",
          },
          { status: 409 },
        );
      }

      console.error("Failed to reschedule reservation:", error);

      return Response.json(
        { error: "No se pudo reprogramar la reserva." },
        { status: 500 },
      );
    }
  }

  return Response.json(
    { error: "No se pudo reprogramar la reserva." },
    { status: 409 },
  );
}
