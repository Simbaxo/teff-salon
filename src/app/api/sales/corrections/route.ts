import { pricedCommissions } from "@/lib/employees/rates";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import { dayOf, validDate, methods, money, monday } from "@/lib/sales/report";
import { getTeffDayStart, getTeffToday } from "@/lib/datetime";
import { lockPayrollWeek } from "@/lib/payroll/period-lock";
import { calculateCheckoutCommissions } from "@/lib/checkout/technician-attribution";
import { calculateBoldProcessingFee } from "@/lib/checkout/bold-processing-fee";
import { lockCashbox } from "@/lib/cashbox/lock";
import { calculateCashboxBalance } from "@/lib/cashbox/balance";
import { isCashboxWriteEnabled } from "@/lib/cashbox/is-write-enabled";
import { scheduleCashboxAlert } from "@/lib/cashbox/owner-alert";

class Conflict extends Error {}
function ensure(
  condition: unknown,
  message = "Cambio inválido. Actualiza el recibo.",
): asserts condition {
  if (!condition) throw new Conflict(message);
}
export async function POST(req: Request) {
  const user = (await auth())?.user,
    ownerId = Number(user?.id);
  if (user?.role !== "OWNER" || !Number.isSafeInteger(ownerId))
    return new Response(null, { status: 403 });
  try {
    const body = await req.json().catch(() => null);
    ensure(
      body &&
        typeof body.reason === "string" &&
        body.reason.trim().length >= 5 &&
        body.reason.length <= 500,
      "Escribe un motivo de 5 a 500 caracteres.",
    );
    const { saleId, kind, target, value, token } = body as {
      saleId: number;
      kind: string;
      target: number;
      value: string;
      token?: string;
    };
    const reason = body.reason.trim();
    ensure(
      Number.isSafeInteger(saleId) &&
        saleId > 0 &&
        typeof value === "string" &&
        ["service", "tip", "date", "payment"].includes(kind),
    );
    const result = await prisma.$transaction(
      async (tx) => {
        const owner = await tx.user.findUnique({ where: { id: ownerId } });
        ensure(owner?.active && owner.role === "OWNER", "Sin autorización.");
        const ordered = { orderBy: { id: "asc" as const } };
        const s = await tx.sale.findUnique({
          where: { id: saleId },
          include: {
            lineItems: ordered,
            payments: ordered,
            tips: ordered,
            commissions: ordered,
            saleAppointments: {
              orderBy: { appointmentId: "asc" },
              include: {
                appointment: {
                  select: { employeeId: true, date: true, status: true },
                },
              },
            },
            loyaltyRedemption: { select: { id: true } },
            qualifyingReferral: true,
            _count: {
              select: {
                refundRequests: true,
                refunds: true,
                loyaltyReviewCases: true,
                loyaltyStamps: true,
                loyaltyQualifyingVisits: true,
              },
            },
          },
        });
        ensure(
          s &&
            s.saleAppointments.length &&
            s.saleAppointments.every(
              (a) => a.appointment.status === "COMPLETED",
            ),
          "Solo se admiten ventas completadas.",
        );
        ensure(
          !s.loyaltyRedemption &&
            !s.qualifyingReferral &&
            !Object.values(s._count).some(Boolean),
          "Venta protegida por Rewards o devoluciones.",
        );
        ensure(
          !s.groupPaymentId || kind === "service" || kind === "tip",
          "No se puede modificar el pago o fecha de un cobro grupal.",
        );
        const day = dayOf(s.createdAt);
        const serviceWeeks = new Set(
          s.saleAppointments.map((a) =>
            monday(a.appointment.date.toISOString().slice(0, 10)),
          ),
        );
        ensure(serviceWeeks.size === 1, "La venta abarca varias semanas.");
        if (kind === "date")
          ensure(validDate(value) && value !== day && value <= getTeffToday());
        const weeks = [
          ...new Set([
            ...serviceWeeks,
            monday(day),
            ...(kind === "date" ? [monday(value)] : []),
          ]),
        ]
          .sort()
          .map((w) => new Date(w + "T00:00:00Z"));
        for (const w of weeks) await lockPayrollWeek(tx, w);
        ensure(
          !(await tx.payrollPeriod.count({
            where: { startDate: { in: weeks } },
          })) &&
            s.commissions.every(
              (c) => c.status === "PENDING" && !c.paidAt && !c.payrollEntryId,
            ) &&
            s.tips.every(
              (t) =>
                !t.payrollEntryId &&
                (t.paymentMethod === "CASH" ||
                  (!t.paidAt && t.status === "PENDING")),
            ),
          "Nómina iniciada o pago liquidado. Venta protegida.",
        );
        const last = await tx.saleCorrection.findFirst({
          where: { saleId },
          orderBy: { id: "desc" },
          select: { id: true },
        });
        const employees = await tx.employee.findMany({
          select: {
            id: true,
            name: true,
            active: true,
            isBookable: true,
            compensationType: true,
          },
        });
        const name = (id: number | null) =>
          employees.find((e) => e.id === id)?.name || "Sin asignar";
        const employeeId = Number(value);
        if (kind === "service" || kind === "tip")
          ensure(
            employees.some(
              (e) =>
                e.id === employeeId &&
                e.active &&
                e.isBookable &&
                e.compensationType === "COMMISSION",
            ),
          );
        const before: string[] = [],
          after: string[] = [];
        const fingerprint = () =>
          createHash("sha256")
            .update(
              JSON.stringify({
                ownerId,
                s,
                last,
                kind,
                target,
                value,
                reason,
                before,
                after,
              }),
            )
            .digest("hex");
        function approved() {
          if (!token) return false;
          ensure(
            fingerprint() === token,
            "Datos modificados. Vuelve a revisar.",
          );
          return true;
        }
        let cash = false;
        if (kind === "service") {
          const item = s.lineItems.find(
            (i) => i.id === target && i.itemType === "SERVICE",
          );
          ensure(
            item &&
              item.employeeId !== employeeId &&
              s.lineItems.every(
                (i) =>
                  i.employeeId &&
                  (i.itemType === "SERVICE" ||
                    (i.itemType === "ADDON" && i.parentLineItemId)),
              ),
            "Esta venta no tiene asignaciones completas o la técnica es la misma.",
          );
          const changed = s.lineItems.filter(
            (i) => i.id === target || i.parentLineItemId === target,
          );
          const plan = s.lineItems.map((i) => ({
            employeeId: changed.includes(i) ? employeeId : i.employeeId!,
            price: i.unitPrice,
          }));
          ensure(
            s.subtotal > 0 &&
              plan.reduce((n, i) => n + i.price, 0) === s.subtotal &&
              s.finalTotal === s.subtotal - s.discountTotal,
          );
          const week = new Date([...serviceWeeks][0]);
          const original = await pricedCommissions(tx,s.commissions,week);
          const calc = await pricedCommissions(tx,calculateCheckoutCommissions(plan, s.discountTotal),week);
          ensure(
            s.commissions.length &&
              s.commissions.every((c,i) => c.commissionRate === original[i].commissionRate && c.commissionAmount === original[i].commissionAmount) &&
              calc.reduce((n, c) => n + c.commissionBase, 0) === s.finalTotal,
            "Revisa la base de comisiones.",
          );
          const labels = changed.map((i) => i.itemName).join(" + ");
          before.push(
            labels + " · " + name(item.employeeId),
            ...s.commissions.map(
              (c) =>
                "Comisión " +
                name(c.employeeId) +
                " " +
                money(c.commissionAmount),
            ),
          );
          after.push(
            labels + " · " + name(employeeId),
            ...calc.map(
              (c) =>
                "Comisión " +
                name(c.employeeId) +
                " " +
                money(c.commissionAmount),
            ),
          );
          const appt = s.saleAppointments.find(
            (a) => a.appointmentId === item.appointmentId,
          );
          const sync =
            appt &&
            s.lineItems.every(
              (i, j) =>
                i.appointmentId !== item.appointmentId ||
                plan[j].employeeId === employeeId,
            );
          if (sync) {
            before.push("Agenda · " + name(appt.appointment.employeeId));
            after.push("Agenda · " + name(employeeId));
            ensure(
              s.tips.every((t) =>
                s.saleAppointments.some(
                  (a) =>
                    (a === appt ? employeeId : a.appointment.employeeId) ===
                    t.employeeId,
                ),
              ),
              "Revisa primero las propinas de la técnica original.",
            );
          }
          ensure(
            calc.every((c) => c.commissionBase > 0),
            "Producción inválida.",
          );
          if (approved()) {
            await tx.saleLineItem.updateMany({
              where: { saleId, id: { in: changed.map((i) => i.id) } },
              data: { employeeId },
            });
            if (sync)
              await tx.appointment.update({
                where: { id: appt.appointmentId },
                data: { employeeId },
              });
            await tx.commission.deleteMany({ where: { saleId } });
            await tx.commission.createMany({
              data: calc.map((c) => ({ ...c, saleId, createdAt: s.createdAt })),
            });
          }
        } else if (kind === "tip") {
          const tip = s.tips.find((t) => t.id === target);
          ensure(
            tip &&
              tip.status === "PENDING" &&
              tip.paymentMethod !== "CASH" &&
              tip.employeeId !== employeeId &&
              s.saleAppointments.some(
                (a) => a.appointment.employeeId === employeeId,
              ),
            "Elige otra técnica de la visita con propina electrónica pendiente.",
          );
          before.push(
            "Propina " + money(tip.amount) + " · " + name(tip.employeeId),
          );
          after.push("Propina " + money(tip.amount) + " · " + name(employeeId));
          if (approved())
            await tx.tip.update({
              where: { id: target },
              data: { employeeId },
            });
        } else {
          const payment = s.payments.find((p) => p.id === target);
          if (kind === "payment")
            ensure(
              payment &&
                Object.hasOwn(methods, value) &&
                !s.payments.some((p) => p.paymentMethod === value) &&
                !s.tips.some((t) => t.paymentMethod === payment.paymentMethod),
              "Método repetido o vinculado a propinas.",
            );
          const delta =
            kind === "date"
              ? +getTeffDayStart(value) - +getTeffDayStart(day)
              : 0;
          const shifted = (d: Date) => new Date(+d + delta);
          ensure(
            shifted(s.createdAt) <= new Date(),
            "La hora del cobro quedaría en el futuro.",
          );
          cash =
            kind === "date"
              ? s.payments.some((p) => p.paymentMethod === "CASH")
              : value === "CASH" || payment?.paymentMethod === "CASH";
          if (cash) {
            ensure(isCashboxWriteEnabled(), "Caja deshabilitada.");
            await lockCashbox(tx);
            const box = await tx.cashbox.findUnique({ where: { id: 1 } });
            ensure(
              box &&
                s.payments.every(
                  (p) =>
                    p.createdAt >= box.openedAt &&
                    shifted(p.createdAt) >= box.openedAt,
                ),
              "Fuera del período de caja.",
            );
            const since = new Date(
              Math.min(
                ...s.payments.map((p) =>
                  Math.min(+p.createdAt, +shifted(p.createdAt)),
                ),
              ),
            );
            ensure(
              !(await tx.cashCount.count({
                where: { cashboxId: box.id, createdAt: { gte: since } },
              })),
              "Ya hay un arqueo posterior.",
            );
            const { balance } = await calculateCashboxBalance(tx, box);
            const next =
              balance +
              (kind === "payment" && payment
                ? value === "CASH"
                  ? payment.amount
                  : -payment.amount
                : 0);
            ensure(next >= 0, "Saldo de caja insuficiente.");
            before.push("Caja " + money(balance));
            after.push("Caja " + money(next));
          }
          if (kind === "date") {
            before.push("Fecha de cobro " + day);
            after.push("Fecha de cobro " + value + " · sin mover el servicio");
            if (approved()) {
              await tx.sale.update({
                where: { id: saleId },
                data: { createdAt: shifted(s.createdAt) },
              });
              for (const p of s.payments)
                await tx.payment.update({
                  where: { id: p.id },
                  data: { createdAt: shifted(p.createdAt) },
                });
            }
          } else if (payment) {
            const processingFee =
              value === "BOLD" ? calculateBoldProcessingFee(payment.amount) : 0;
            before.push(
              methods[payment.paymentMethod] +
                " " +
                money(payment.amount) +
                " · recargo " +
                money(payment.processingFee),
            );
            after.push(
              methods[value] +
                " " +
                money(payment.amount) +
                " · recargo " +
                money(processingFee),
            );
            if (approved())
              await tx.payment.update({
                where: { id: target },
                data: { paymentMethod: value, processingFee },
              });
          }
        }
        const hash = fingerprint();
        if (token) {
          await tx.saleCorrection.create({
            data: {
              saleId,
              ownerId,
              ownerName: owner.name,
              reason,
              before,
              after,
            },
          });
        }
        return { token: hash, before, after, cash };
      },
      { isolationLevel: "Serializable", timeout: 15000 },
    );
    if (token && result.cash) scheduleCashboxAlert();
    return Response.json(result);
  } catch (e) {
    return Response.json(
      {
        error:
          e instanceof Conflict
            ? e.message
            : "No se pudo realizar la corrección. Actualiza la venta.",
      },
      { status: 409 },
    );
  }
}
