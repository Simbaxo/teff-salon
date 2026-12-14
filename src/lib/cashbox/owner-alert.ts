import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendPushNotification } from "@/lib/push";
import { calculateCashboxBalance } from "./balance";
import { lockCashbox } from "./lock";
import { cashboxAlertText, exceedsCashLimit } from "./threshold";

export async function checkCashboxAlert(
  db = prisma,
  send = sendPushNotification,
) {
  const token = randomUUID();
  const devices = await db.$transaction(async (tx) => {
    await lockCashbox(tx);
    const box = await tx.cashbox.findUnique({ where: { id: 1 } });
    if (!box) return [];
    const { balance } = await calculateCashboxBalance(tx, box);
    if (!exceedsCashLimit(balance)) {
      await tx.pushSubscription.updateMany({
        where: { cashboxAlertToken: { not: null } },
        data: { cashboxAlertToken: null },
      });
      return [];
    }
    // Claim once per device across concurrent checkouts. Never hold a lock during delivery.
    return tx.pushSubscription.updateManyAndReturn({
      where: { cashboxAlertToken: null, user: { active: true, role: "OWNER" } },
      data: { cashboxAlertToken: token },
      select: { id: true, userId: true },
    });
  });

  await Promise.all(
    devices.map(async (device) => {
      const claim = {
        id: device.id,
        userId: device.userId,
        cashboxAlertToken: token,
      };
      try {
        const current = await db.pushSubscription.findFirst({
          where: { ...claim, user: { active: true, role: "OWNER" } },
          select: { endpoint: true, p256dh: true, auth: true },
        });
        if (!current) return;
        await send(current, {
          title: "TEFF · Alerta de caja",
          body: cashboxAlertText,
          url: "/cashbox",
        });
      } catch {
        // Only release this delivery. A later balance change can retry it.
        await db.pushSubscription.updateMany({
          where: claim,
          data: { cashboxAlertToken: null },
        });
        console.error("Cashbox push failed", device.id);
      }
    }),
  );
}

export function scheduleCashboxAlert() {
  if (process.env.VERCEL_ENV !== "production") return;
  try {
    after(async () => {
      try {
        await checkCashboxAlert();
      } catch {
        console.error("Cashbox alert check failed");
      }
    });
  } catch {
    // A notification must never turn a committed sale into a checkout error.
    console.error("Cashbox alert scheduling failed");
  }
}
