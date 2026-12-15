import type { Prisma } from "@/generated/prisma/client";
import { queueGoogleCalendarSync } from "@/lib/google-calendar/queue";
import { remaining, requireStaff as check } from "./center";

export async function decideLeave(
  tx: Prisma.TransactionClient,
  employeeId: number,
  id: string,
  action: string,
) {
  const leave = await tx.staffLeave.findFirst({ where: { employeeId, id } });
  check(
    leave && leave.status === (action === "CANCELLED" ? "APPROVED" : "PENDING"),
    "La solicitud cambió. Actualiza la página.",
  );
  const { start, end, kind } = leave;
  const employee = await tx.employee.findUniqueOrThrow({
    where: { id: employeeId },
    select: { active: true, record: true },
  });
  const groupId = "personal-" + id;
  let blocks: { id: number }[] = [];
  if (action === "APPROVED") {
    check(employee.active, "Empleado inactivo.");
    const approved = await tx.staffLeave.findMany({
      where: { employeeId, status: "APPROVED" },
    });
    check(
      !approved.some((l) => l.start <= end && l.end >= start),
      "Ya hay una ausencia aprobada para esas fechas.",
    );
    check(
      kind !== "Vacaciones" ||
        remaining(employee.record?.vacationDays ?? 0, approved) >= leave.days,
      "Saldo de vacaciones insuficiente.",
    );
    const range = { employeeId, date: { gte: start, lte: end } };
    check(
      !(await tx.appointment.findFirst({
        where: {
          ...range,
          status: { in: ["REQUESTED", "BOOKED", "CHECKED_IN", "IN_PROGRESS"] },
        },
        select: { id: true },
      })),
      "Hay citas sin finalizar en esas fechas. Revisa la Agenda.",
    );
    check(
      !(await tx.employeeScheduleBlock.findFirst({ where: range })),
      "Ya hay un bloqueo en esas fechas.",
    );
    const data = [];
    for (let i = +start; i <= +end; i += 86400000)
      data.push({
        employeeId,
        date: new Date(i),
        startTime: "00:00",
        endTime: "23:59",
        reason: "No disponible",
        groupId,
      });
    blocks = await tx.employeeScheduleBlock.createManyAndReturn({
      data,
      select: { id: true },
    });
  } else if (action === "CANCELLED") {
    blocks = await tx.employeeScheduleBlock.findMany({
      where: { employeeId, groupId },
      select: { id: true },
    });
    await tx.employeeScheduleBlock.deleteMany({
      where: { employeeId, groupId },
    });
  } else check(action === "REJECTED");
  await tx.staffLeave.update({ where: { id }, data: { status: action } });
  if (process.env.TEFF_GOOGLE_CALENDAR_QUEUE_ENABLED === "true") {
    for (const b of blocks)
      await queueGoogleCalendarSync(tx, "SCHEDULE_BLOCK", b.id);
  }
  return (
    kind +
    " · " +
    { APPROVED: "Aprobada", CANCELLED: "Anulada", REJECTED: "Rechazada" }[
      action
    ] +
    " · " +
    start.toISOString().slice(0, 10)
  );
}
