import type { Prisma } from "@/generated/prisma/client";
import { getTeffDayStart, addTeffDays } from "../datetime";
import { dayOf, normalize, summarize } from "./report";
const person = { select: { id: true, name: true } };
export async function report(
  tx: Prisma.TransactionClient,
  from: string,
  to: string,
  p: URLSearchParams,
  id = 0,
) {
  const sales = await tx.sale.findMany({
    where: id
      ? { id }
      : {
          createdAt: {
            gte: getTeffDayStart(from),
            lt: getTeffDayStart(addTeffDays(to, 1)),
          },
        },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      createdAt: true,
      finalTotal: true,
      subtotal: true,
      discountTotal: true,
      groupPaymentId: true,
      loyaltyRedemption: { select: { reward: { select: { type: true } } } },
      loyaltyStamps: { select: { id: true }, take: 1 },
      lineItems: {
        orderBy: { id: "asc" },
        select: {
          id: true,
          itemName: true,
          itemType: true,
          itemId: true,
          unitPrice: true,
          employee: person,
          parentLineItemId: true,
        },
      },
      tips: {
        select: {
          id: true,
          employee: person,
          amount: true,
          paymentMethod: true,
          status: true,
        },
      },
      payments: {
        select: {
          id: true,
          amount: true,
          processingFee: true,
          paymentMethod: true,
        },
      },
      saleAppointments: {
        select: {
          appointment: {
            select: {
              date: true,
              bookingId: true,
              booking: { select: { source: true, createdAt: true } },
              customer: { select: { id: true, name: true, phone: true } },
              employee: person,
            },
          },
        },
      },
    },
  });
  const catalog = await tx.service.findMany({
    select: { id: true, category: true },
  });
  const categories = new Map(catalog.map((s) => [s.id, s.category]));
  const staff = new Map<number, string>(),
    services = new Map<string, string>();
  const mapped = sales.map((s) => {
    const appts = s.saleAppointments.map((a) => a.appointment);
    const customers = [
      ...new Map(appts.map((a) => [a.customer.id, a.customer])).values(),
    ];
    const bookings = [
      ...new Set(appts.map((a) => a.bookingId).filter((n): n is number => !!n)),
    ];
    const techs = [
      ...new Map(
        (s.lineItems.some((i) => i.employee)
          ? s.lineItems.flatMap((i) => (i.employee ? [i.employee] : []))
          : appts.map((a) => a.employee)
        ).map((e) => [e.id, e]),
      ).values(),
    ];
    techs.forEach((e) => staff.set(e.id, e.name));
    const items = s.lineItems.map((i) => {
      const category =
        i.itemType === "SERVICE" && i.itemId
          ? (categories.get(i.itemId) ?? "")
          : "";
      if (i.itemType === "SERVICE") services.set(i.itemName, category);
      return { ...i, category };
    });
    const historical = appts.some(
      (a) =>
        a.booking?.source === "INTERNAL" &&
        a.booking.createdAt.getTime() === s.createdAt.getTime(),
    );
    return {
      id: s.id,
      day: dayOf(s.createdAt),
      time: s.createdAt.toLocaleTimeString("es-CO", {
        timeZone: "America/Bogota",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      }),
      finalTotal: s.finalTotal,
      subtotal: s.subtotal,
      discountTotal: s.discountTotal,
      customers,
      bookings,
      techs,
      items,
      historical,
      group: !!s.groupPaymentId,
      reward:
        s.loyaltyRedemption?.reward.type ??
        (s.loyaltyStamps.length ? "STAMP" : ""),
      tips: s.tips,
      payments: s.payments,
      serviceDays: [
        ...new Set(appts.map((a) => a.date.toISOString().slice(0, 10))),
      ],
    };
  });
  const q = normalize(p.get("q") || ""),
    tech = Number(p.get("tech")),
    service = p.get("service"),
    cat = p.get("category"),
    method = p.get("method");
  const rows = mapped.filter((r) => {
    if (
      q &&
      !normalize(
        [
          r.id,
          "#" + r.id,
          ...r.bookings.map((b) => "#" + b),
          ...r.customers.map((c) => c.name),
          ...r.techs.map((t) => t.name),
          ...r.items.map((i) => i.itemName),
        ].join(" "),
      ).includes(q) &&
      !(
        /^[+\d ()-]+$/.test(q) &&
        q.match(/\d/) &&
        r.customers.some((c) =>
          c.phone?.replace(/\D/g, "").includes(q.replace(/\D/g, "")),
        )
      )
    )
      return false;
    if (tech && !r.techs.some((t) => t.id === tech)) return false;
    if (
      (cat || service) &&
      !r.items.some(
        (i) =>
          i.itemType === "SERVICE" &&
          (!cat || i.category === cat) &&
          (!service || service === i.itemName) &&
          (!tech || !i.employee || i.employee.id === tech),
      )
    )
      return false;
    return (
      (!method || r.payments.some((t) => t.paymentMethod === method)) &&
      (!p.has("tips") || r.tips.length) &&
      (!p.has("discount") || r.discountTotal) &&
      (!p.has("mixed") ||
        new Set(r.payments.map((t) => t.paymentMethod)).size > 1) &&
      (!p.has("group") || r.group) &&
      (!p.has("historical") || r.historical)
    );
  });
  return {
    rows,
    summary: summarize(rows),
    staff: [...staff],
    services: [...services],
  };
}
export type Receipt = Awaited<ReturnType<typeof report>>["rows"][number];
