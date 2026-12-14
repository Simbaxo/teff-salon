import { auth } from "@/auth";
import { canManageStaff } from "@/lib/auth-roles";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { queueGoogleCalendarSync } from "@/lib/google-calendar/queue";
import { triggerGoogleCalendarSync } from "@/lib/google-calendar/trigger-sync";
import { queueWhatsAppNotification } from "@/lib/whatsapp/queue";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function PATCH(request: Request, context: RouteContext) {
  const session = await auth();

  if (!session?.user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!canManageStaff(session.user.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await context.params;
  const bookingId = Number(id);

  if (!Number.isSafeInteger(bookingId) || bookingId <= 0) {
    return Response.json(
      { error: "Identificador de reserva inválido." },
      { status: 400 },
    );
  }

  // Preserve compatibility with existing check-in requests.
  const action = new URL(request.url).searchParams.get("action") ?? "CHECK_IN";

  if (
    !["CHECK_IN", "UNDO_CHECK_IN", "CANCEL", "CANCEL_UPCOMING"].includes(action)
  ) {
    return Response.json(
      { error: "Acción de reserva inválida." },
      { status: 400 },
    );
  }

  const undoCheckIn = action === "UNDO_CHECK_IN";

  const cancelUpcoming = action === "CANCEL_UPCOMING";
  const cancelBooking = action === "CANCEL" || cancelUpcoming;

  const expectedAppointments = cancelUpcoming
    ? (await request.json().catch(() => null))?.expectedAppointments
    : null;

  if (
    cancelUpcoming &&
    (!Array.isArray(expectedAppointments) || expectedAppointments.length === 0)
  ) {
    return Response.json(
      { error: "Información de reserva inválida." },
      { status: 400 },
    );
  }
  const calendarQueueEnabled =
    process.env.TEFF_GOOGLE_CALENDAR_QUEUE_ENABLED === "true";
  const whatsappQueueEnabled =
    process.env.TEFF_WHATSAPP_QUEUE_ENABLED === "true";

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const result = await prisma.$transaction(
        async (tx) => {
          // Coordinate concurrent check-in requests for this booking.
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
              appointments: {
                select: {
                  id: true,
                  status: true,
                  employeeId: true,
                  date: true,
                  startTime: true,
                  duration: true,
                },
              },
            },
          });

          if (!booking || booking.appointments.length === 0) {
            return { type: "NOT_FOUND" as const };
          }

          // Undo arrival for every unfinished service in the reservation.
          if (undoCheckIn) {
            const appointmentIds = booking.appointments.map(
              (appointment) => appointment.id,
            );

            const hasLinkedSale = await tx.saleAppointment.count({
              where: {
                appointmentId: { in: appointmentIds },
              },
            });

            if (
              hasLinkedSale > 0 ||
              booking.appointments.some(
                (appointment) => appointment.status === "COMPLETED",
              )
            ) {
              return { type: "COMPLETED_BOOKING" as const };
            }

            const eligibleIds = booking.appointments
              .filter(
                (appointment) =>
                  appointment.status === "CHECKED_IN" ||
                  appointment.status === "IN_PROGRESS",
              )
              .map((appointment) => appointment.id);

            if (eligibleIds.length === 0) {
              return { type: "NO_ARRIVED_SERVICES" as const };
            }

            const updated = await tx.appointment.updateMany({
              where: {
                id: { in: eligibleIds },
                bookingId,
                status: {
                  in: ["CHECKED_IN", "IN_PROGRESS"],
                },
              },
              data: {
                status: "BOOKED",
                checkedInAt: null,
                startedAt: null,
              },
            });

            if (updated.count !== eligibleIds.length) {
              throw new Error("BOOKING_CHECK_IN_CHANGED");
            }

            return {
              type: "CHECK_IN_UNDONE" as const,
              updatedCount: updated.count,
              appointmentIds: eligibleIds,
            };
          }

          // Cancel all unfinished services atomically.
          if (cancelBooking) {
            if (cancelUpcoming) {
              const reservationChanged =
                expectedAppointments.length !== booking.appointments.length ||
                booking.appointments.some(
                  (appointment) =>
                    !expectedAppointments.some(
                      (expected: {
                        id: number;
                        employeeId: number;
                        date: string;
                        startTime: string;
                        duration: number;
                        status: string;
                      }) =>
                        expected?.id === appointment.id &&
                        expected.employeeId === appointment.employeeId &&
                        expected.date ===
                          appointment.date.toISOString().slice(0, 10) &&
                        expected.startTime === appointment.startTime &&
                        expected.duration === appointment.duration &&
                        expected.status === appointment.status,
                    ),
                );

              if (reservationChanged) {
                return { type: "RESERVATION_CHANGED" as const };
              }

              if (
                booking.appointments.some(
                  (appointment) =>
                    !["REQUESTED", "BOOKED"].includes(appointment.status),
                )
              ) {
                return { type: "CANCELLATION_RESTRICTED" as const };
              }
            }
            const appointmentIds = booking.appointments.map(
              (appointment) => appointment.id,
            );

            const hasLinkedSale = await tx.saleAppointment.count({
              where: {
                appointmentId: { in: appointmentIds },
              },
            });

            if (
              hasLinkedSale > 0 ||
              booking.appointments.some(
                (appointment) => appointment.status === "COMPLETED",
              )
            ) {
              return { type: "COMPLETED_BOOKING" as const };
            }

            const eligibleIds = booking.appointments
              .filter((appointment) =>
                ["REQUESTED", "BOOKED", "CHECKED_IN", "IN_PROGRESS"].includes(
                  appointment.status,
                ),
              )
              .map((appointment) => appointment.id);

            if (eligibleIds.length === 0) {
              return { type: "NO_CANCELLABLE_SERVICES" as const };
            }

            const updated = await tx.appointment.updateMany({
              where: {
                id: { in: eligibleIds },
                bookingId,
                status: {
                  in: ["REQUESTED", "BOOKED", "CHECKED_IN", "IN_PROGRESS"],
                },
              },
              data: {
                status: "CANCELLED",
              },
            });

            if (updated.count !== eligibleIds.length) {
              throw new Error("BOOKING_CHECK_IN_CHANGED");
            }

            const cancelledAppointments = await tx.appointment.findMany({
              where: {
                id: { in: eligibleIds },
              },
              orderBy: [{ date: "asc" }, { startTime: "asc" }, { id: "asc" }],
              include: {
                customer: {
                  select: { phone: true },
                },
              },
            });

            if (calendarQueueEnabled) {
              for (const appointment of cancelledAppointments) {
                await queueGoogleCalendarSync(
                  tx,
                  "APPOINTMENT",
                  appointment.id,
                );
              }
            }

            if (whatsappQueueEnabled) {
              await tx.whatsAppNotification.updateMany({
                where: {
                  bookingId,
                  status: "PENDING",
                },
                data: {
                  status: "CANCELLED",
                },
              });

              // The earliest cancelled service supplies the date and time
              // for the reservation-level cancellation.
              const [firstCancelled] = cancelledAppointments;
              const recipientPhone = firstCancelled?.customer.phone;

              if (firstCancelled && recipientPhone) {
                await queueWhatsAppNotification(tx, {
                  appointmentId: firstCancelled.id,
                  bookingId,
                  type: "APPOINTMENT_CANCELLATION",
                  recipientPhone,
                  appointmentDate: firstCancelled.date,
                  appointmentTime: firstCancelled.startTime,
                  scheduledFor: new Date(),
                  idempotencyKey: `reservation-cancellation:${bookingId}`,
                });
              }
            }

            return {
              type: "BOOKING_CANCELLED" as const,
              updatedCount: updated.count,
              appointmentIds: eligibleIds,
            };
          }

          // Only BOOKED services may transition to CHECKED_IN.
          const eligibleIds = booking.appointments
            .filter((appointment) => appointment.status === "BOOKED")
            .map((appointment) => appointment.id);

          if (eligibleIds.length === 0) {
            const alreadyCheckedIn = booking.appointments.every(
              (appointment) => appointment.status === "CHECKED_IN",
            );

            return {
              type: alreadyCheckedIn
                ? ("ALREADY_CHECKED_IN" as const)
                : ("NO_ELIGIBLE_SERVICES" as const),
              appointmentIds: booking.appointments.map(
                (appointment) => appointment.id,
              ),
            };
          }

          const updated = await tx.appointment.updateMany({
            where: {
              id: { in: eligibleIds },
              bookingId,
              status: "BOOKED",
            },
            data: {
              status: "CHECKED_IN",
              checkedInAt: new Date(),
            },
          });

          if (updated.count !== eligibleIds.length) {
            throw new Error("BOOKING_CHECK_IN_CHANGED");
          }

          return {
            type: "CHECKED_IN" as const,
            updatedCount: updated.count,
            appointmentIds: eligibleIds,
          };
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          maxWait: 10_000,
          timeout: 30_000,
        },
      );

      if (result.type === "COMPLETED_BOOKING") {
        return Response.json(
          {
            error:
              "No se puede modificar una reserva con servicios finalizados.",
          },
          { status: 409 },
        );
      }

      if (result.type === "NO_ARRIVED_SERVICES") {
        return Response.json(
          {
            error: "Esta reserva no tiene servicios con llegada registrada.",
          },
          { status: 409 },
        );
      }

      if (result.type === "CHECK_IN_UNDONE") {
        return Response.json({
          success: true,
          bookingId,
          appointmentIds: result.appointmentIds,
          updatedCount: result.updatedCount,
        });
      }

      if (result.type === "RESERVATION_CHANGED") {
        return Response.json(
          {
            error: "La reserva cambió. Actualiza la página antes de cancelar.",
          },
          { status: 409 },
        );
      }

      if (result.type === "CANCELLATION_RESTRICTED") {
        return Response.json(
          {
            error:
              "Solo se pueden cancelar reservas con servicios pendientes o reservados.",
          },
          { status: 409 },
        );
      }

      if (result.type === "NO_CANCELLABLE_SERVICES") {
        return Response.json(
          {
            error: "Esta reserva no tiene servicios pendientes de cancelación.",
          },
          { status: 409 },
        );
      }

      if (result.type === "BOOKING_CANCELLED") {
        // Trigger synchronization only after a successful commit.
        if (calendarQueueEnabled) {
          triggerGoogleCalendarSync();
        }

        return Response.json({
          success: true,
          bookingId,
          appointmentIds: result.appointmentIds,
          updatedCount: result.updatedCount,
        });
      }

      if (result.type === "NOT_FOUND") {
        return Response.json(
          { error: "Reserva no encontrada." },
          { status: 404 },
        );
      }

      if (result.type === "NO_ELIGIBLE_SERVICES") {
        return Response.json(
          {
            error: "Esta reserva no tiene servicios pendientes de llegada.",
          },
          { status: 409 },
        );
      }

      if (result.type === "ALREADY_CHECKED_IN") {
        return Response.json({
          success: true,
          alreadyCheckedIn: true,
          bookingId,
          appointmentIds: result.appointmentIds,
          updatedCount: 0,
        });
      }

      return Response.json({
        success: true,
        alreadyCheckedIn: false,
        bookingId,
        appointmentIds: result.appointmentIds,
        updatedCount: result.updatedCount,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2034" &&
        attempt < 2
      ) {
        continue;
      }

      if (
        error instanceof Error &&
        error.message === "BOOKING_CHECK_IN_CHANGED"
      ) {
        return Response.json(
          {
            error:
              "La reserva cambió durante el registro de llegada. Actualiza e intenta nuevamente.",
          },
          { status: 409 },
        );
      }

      console.error("Booking check-in failed:", error);

      return Response.json(
        {
          error: "No se pudo registrar la llegada del cliente.",
        },
        { status: 500 },
      );
    }
  }

  return Response.json(
    { error: "No se pudo completar el registro de llegada." },
    { status: 500 },
  );
}
