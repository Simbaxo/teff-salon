import { del } from "@vercel/blob";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { auth } from "@/auth";
import { canManageStaff } from "@/lib/auth-roles";
import { queueGoogleCalendarSync } from "@/lib/google-calendar/queue";
import { triggerGoogleCalendarSync } from "@/lib/google-calendar/trigger-sync";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const session = await auth();

    if (!session?.user) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!canManageStaff(session.user.role)) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }

    const { id } = await context.params;
    const appointmentId = Number(id);

    if (!appointmentId) {
      return Response.json(
        { error: "Invalid appointment ID" },
        { status: 400 },
      );
    }

    const appointment = await prisma.appointment.findUnique({
      where: {
        id: appointmentId,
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
      },
    });

    if (!appointment) {
      return Response.json({ error: "Appointment not found" }, { status: 404 });
    }

    return Response.json(appointment);
  } catch (error) {
    console.error("Failed to load appointment:", error);

    return Response.json(
      { error: "Unable to load appointment" },
      { status: 500 },
    );
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const session = await auth();

    if (!session?.user) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!canManageStaff(session.user.role)) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }

    const { id } = await context.params;
    const appointmentId = Number(id);

    if (!Number.isInteger(appointmentId) || appointmentId <= 0) {
      return Response.json(
        { error: "Invalid appointment ID" },
        { status: 400 },
      );
    }

    const result = await prisma.$transaction(
      async (tx) => {
        // Coordinate deletion with checkout before removing any records.
        await tx.$queryRaw`
      SELECT id
      FROM "Appointment"
      WHERE id = ${appointmentId}
      FOR UPDATE
    `;

        const appointment = await tx.appointment.findUnique({
          where: {
            id: appointmentId,
          },
          select: {
            id: true,
            bookingId: true,
            status: true,
            _count: {
              select: {
                saleAppointments: true,
                saleLineItems: true,
              },
            },
          },
        });

        if (!appointment) {
          return "NOT_FOUND" as const;
        }

        // Protect finalized services and financial history.
        if (
          appointment.status === "COMPLETED" ||
          appointment._count.saleAppointments > 0 ||
          appointment._count.saleLineItems > 0
        ) {
          return "LINKED_TO_SALE" as const;
        }

        const deletableStatuses = [
          "REQUESTED",
          "BOOKED",
          "CHECKED_IN",
          "IN_PROGRESS",
        ];

        if (!deletableStatuses.includes(appointment.status)) {
          return "INVALID_STATUS" as const;
        }

        // Preserve notification history but cancel pending deliveries.
        await tx.whatsAppNotification.updateMany({
          where: {
            appointmentId,
            status: "PENDING",
          },
          data: {
            status: "CANCELLED",
          },
        });

        await tx.appointmentAddon.deleteMany({
          where: {
            appointmentId,
          },
        });

        await tx.appointmentService.deleteMany({
          where: {
            appointmentId,
          },
        });

        await tx.appointment.delete({
          where: {
            id: appointmentId,
          },
        });

        if (process.env.TEFF_GOOGLE_CALENDAR_QUEUE_ENABLED === "true") {
          await queueGoogleCalendarSync(tx, "APPOINTMENT", appointmentId);
        }

        // Keep the reservation if other appointment blocks remain.
        if (appointment.bookingId !== null) {
          const remainingAppointments = await tx.appointment.count({
            where: {
              bookingId: appointment.bookingId,
            },
          });

          if (remainingAppointments === 0) {
            const booking = await tx.booking.delete({
              where: {
                id: appointment.bookingId,
              },
              select: { designPhotoPath: true },
            });
            return { designPhotoPath: booking.designPhotoPath };
          }
        }

        return { designPhotoPath: null };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    );

    if (result === "NOT_FOUND") {
      return Response.json({ error: "Cita no encontrada." }, { status: 404 });
    }

    if (result === "LINKED_TO_SALE") {
      return Response.json(
        {
          error:
            "No se puede eliminar una cita finalizada o vinculada a una venta.",
        },
        { status: 409 },
      );
    }

    if (result === "INVALID_STATUS") {
      return Response.json(
        {
          error:
            "No se puede eliminar una cita cancelada o marcada como no asistida.",
        },
        { status: 409 },
      );
    }

    const photoToken = process.env.CUSTOMER_PHOTOS_BLOB_READ_WRITE_TOKEN;
    if (result.designPhotoPath && photoToken) {
      await del(result.designPhotoPath, { token: photoToken })
        .catch(() => console.error("Could not remove the deleted booking's design photo."));
    }

    // Trigger Google Calendar synchronization only after
    // the appointment deletion transaction has committed.
    if (process.env.TEFF_GOOGLE_CALENDAR_QUEUE_ENABLED === "true") {
      triggerGoogleCalendarSync();
    }

    return Response.json({
      success: true,
      deletedAppointmentId: appointmentId,
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2034"
    ) {
      return Response.json(
        {
          error:
            "La cita fue modificada por otra operación. Actualiza e inténtalo nuevamente.",
          conflictType: "APPOINTMENT_CHANGED",
        },
        { status: 409 },
      );
    }

    console.error("Failed to delete appointment:", error);

    return Response.json(
      { error: "Unable to delete appointment" },
      { status: 500 },
    );
  }
}
