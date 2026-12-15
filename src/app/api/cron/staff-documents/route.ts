import { reminderDays } from "@/lib/employees/center";
import { timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { sendPushNotification } from "@/lib/push";
import { getTeffToday, addTeffDays } from "@/lib/datetime";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const received = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from("Bearer " + secret);
  if (
    !secret ||
    secret.length < 32 ||
    received.length !== expected.length ||
    !timingSafeEqual(received, expected)
  )
    return new Response(null, { status: 401 });
  const day = getTeffToday();
  const count = await prisma.staffFile.count({
    where: {
      archived: false,
      employee: { active: true },
      expires: { in: reminderDays.map((n) => new Date(addTeffDays(day, n))) },
    },
  });
  if (!count || process.env.VERCEL_ENV !== "production")
    return Response.json({ sent: 0 });
  const owner = { user: { active: true, role: "OWNER" as const } };
  const devices = await prisma.pushSubscription.updateManyAndReturn({
    where: {
      ...owner,
      OR: [{ staffReminderDay: null }, { staffReminderDay: { lt: day } }],
    },
    data: { staffReminderDay: day },
    select: { id: true, userId: true },
  });
  let sent = 0;
  await Promise.all(
    devices.map(async (d) => {
      const where = { ...d, ...owner, staffReminderDay: day };
      const current = await prisma.pushSubscription.findFirst({ where });
      if (!current) return;
      try {
        await sendPushNotification(current, {
          title: "TEFF · Personal",
          body: "Hay documentos próximos a vencer. Revisa Personal.",
          url: "/admin/employees",
        });
        sent++;
      } catch {
        await prisma.pushSubscription.updateMany({
          where,
          data: { staffReminderDay: null },
        });
      }
    }),
  );
  return Response.json(
    { sent },
    { status: sent === devices.length ? 200 : 503 },
  );
}
