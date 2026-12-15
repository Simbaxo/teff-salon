import { prisma } from "@/lib/prisma";

const headers = {
  "Cache-Control": "no-store",
};

function timeToMinutes(time: string) {
  const [hours, minutes] = time.split(":").map(Number);

  return hours * 60 + minutes;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const date = searchParams.get("date");

  // Require a valid calendar date.
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return Response.json({ error: "Invalid date" }, { status: 400, headers });
  }

  // Match TEFF's existing UTC calendar-date storage.
  const dayStart = new Date(`${date}T00:00:00.000Z`);

  if (
    Number.isNaN(dayStart.getTime()) ||
    dayStart.toISOString().slice(0, 10) !== date
  ) {
    return Response.json({ error: "Invalid date" }, { status: 400, headers });
  }

  const dayEnd = new Date(dayStart.getTime() + 86_400_000);

  try {
    // Retrieve only appointments and blocks for the requested day.
    const [appointments, scheduleBlocks] = await Promise.all([
      prisma.appointment.findMany({
        where: {
          date: {
            gte: dayStart,
            lt: dayEnd,
          },
          status: {
            in: ["BOOKED", "REQUESTED", "CHECKED_IN", "IN_PROGRESS"],
          },
        },
        select: {
          employeeId: true,
          startTime: true,
          duration: true,
        },
      }),

      prisma.employeeScheduleBlock.findMany({
        where: {
          date: {
            gte: dayStart,
            lt: dayEnd,
          },
        },
        select: {
          employeeId: true,
          startTime: true,
          endTime: true,
        },
      }),
    ]);

    // Combine both sources into one lightweight availability response.
    const busyIntervals = [
      ...appointments.map((appointment) => {
        const startMinutes = timeToMinutes(appointment.startTime);

        return {
          employeeId: appointment.employeeId,
          startMinutes,
          endMinutes: startMinutes + appointment.duration,
        };
      }),

      ...scheduleBlocks.map((block) => ({
        employeeId: block.employeeId,
        startMinutes: timeToMinutes(block.startTime),
        endMinutes: timeToMinutes(block.endTime),
      })),
    ];

    return Response.json({ date, busyIntervals }, { headers });
  } catch (error) {
    console.error(
      "Booking availability failed:",
      error instanceof Error ? error.name : "Unknown error",
    );

    return Response.json(
      { error: "Unable to load availability" },
      { status: 500, headers },
    );
  }
}
