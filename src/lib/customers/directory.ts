import { prisma } from "../prisma";
import { getTeffToday, addTeffDays } from "../datetime";
import { isLoyaltyAuthEnabled } from "../loyalty/auth-enabled";
import { calculateStampExpiration } from "../loyalty/dates";
import { dayOf, normalize } from "../sales/report";
import {
  type Visit,
  type Prefs,
  permission,
  gap,
  segment,
  outcomes,
} from "./care";
import { normalizePhoneNumber } from "../phone";

// One row per visit. A sale spanning different customers has no attributable amount.
export async function visitsFor(id: number | null) {
  return prisma.$queryRaw<(Visit & { customerId: number })[]>`
 WITH blocks AS (
 SELECT a.*,l."saleId", coalesce('s'||l."saleId",'b'||a."bookingId",'a'||a.id) AS k
 FROM "Appointment" a LEFT JOIN "SaleAppointment" l ON l."appointmentId"=a.id
 WHERE a.status='COMPLETED' AND (${id}::int IS NULL OR a."customerId"=${id}::int)
 ), grouped AS (
 SELECT "customerId", k, max(date) AS d,max("startTime") AS t,"saleId",array_agg(id) AS ids
 FROM blocks GROUP BY "customerId",k,"saleId"
 ), sales AS (
 SELECT l."saleId",min(a."customerId") AS cid FROM "SaleAppointment" l JOIN "Appointment" a ON a.id=l."appointmentId"
 GROUP BY l."saleId" HAVING count(distinct a."customerId")=1
 )
 SELECT g."customerId",g.k AS key,to_char(g.d,'YYYY-MM-DD') AS day,s."finalTotal" AS amount,
 coalesce((SELECT jsonb_agg(jsonb_build_object('id',i."itemId",'name',i."itemName",'tech',coalesce(e.name,''),'employeeId',e.id,'category',coalesce(v.category,'')) ORDER BY i.id)
 FROM "SaleLineItem" i LEFT JOIN "Employee" e ON e.id=i."employeeId" LEFT JOIN "Service" v ON v.id=i."itemId"
 WHERE i."saleId"=s.id AND i."itemType"='SERVICE'),
 (SELECT jsonb_agg(jsonb_build_object('id',v.id,'name',v."nameEs",'tech',e.name,'employeeId',e.id,'category',v.category) ORDER BY b."startTime",v.id)
 FROM "Appointment" b JOIN "AppointmentService" j ON j."appointmentId"=b.id JOIN "Service" v ON v.id=j."serviceId" JOIN "Employee" e ON e.id=b."employeeId" WHERE b.id=ANY(g.ids) AND g."saleId" IS NULL),'[]'::jsonb) AS items
 FROM grouped g LEFT JOIN sales x ON x."saleId"=g."saleId" AND x.cid=g."customerId" LEFT JOIN "Sale" s ON s.id=x."saleId"
 ORDER BY g.d DESC,g.t DESC,g.k DESC`;
}
export async function directory() {
  const today = getTeffToday(),
    now = new Date();
  const program = isLoyaltyAuthEnabled()
    ? await prisma.loyaltyProgram.findUnique({ where: { id: 1 } })
    : null;
  const enabled = !!program && program.status !== "DRAFT";
  const [customers, visits] = await Promise.all([
    prisma.customer.findMany({
      select: {
        id: true,
        name: true,
        phone: true,
        email: true,
        noOutreach: true,
        preferences: true,
        bookings: { select: { id: true } },
        appointments: {
          where: {
            OR: [
              { status: "NO_SHOW" },
              {
                date: { gte: new Date(today) },
                status: {
                  in: ["REQUESTED", "BOOKED", "IN_PROGRESS", "CHECKED_IN"],
                },
              },
            ],
          },
          select: {
            id: true,
            date: true,
            startTime: true,
            status: true,
            bookingId: true,
          },
          orderBy: [{ date: "asc" }, { startTime: "asc" }],
        },
        events: {
          where: { kind: { in: outcomes.concat("Inicio") } },
          orderBy: { id: "desc" },
          select: {
            id: true,
            kind: true,
            createdAt: true,
            due: true,
            actor: { select: { name: true } },
          },
        },
        loyaltyMember: {
          select: {
            status: true,
            verifiedPhone: true,
            phoneVerifiedAt: true,
            termsVersion: true,
            privacyPolicyVersion: true,
            termsAcceptedAt: true,
            privacyPolicyAcceptedAt: true,
            whatsappConsent: true,
            enrolledAt: true,
            birthday: { select: { monthDay: true } },
            lastQualifyingVisitAt: true,
            _count: { select: { stamps: { where: { status: "AVAILABLE" } } } },
            rewards: {
              where: { status: "AVAILABLE", expiresAt: { gt: now } },
              select: { expiresAt: true },
            },
          },
        },
      },
    }),
    visitsFor(null),
  ]);
  const byId = new Map<number, Visit[]>(),
    duplicates = new Map<string, number>();
  for (const v of visits) {
    if (!byId.has(v.customerId)) byId.set(v.customerId, []);
    byId.get(v.customerId)!.push(v);
  }
  const keys = (c: {
    name: string;
    phone: string | null;
    email: string | null;
  }) =>
    [
      "n" + normalize(c.name),
      c.phone && normalizePhoneNumber(c.phone),
      c.email?.trim().toLowerCase(),
    ].filter((x): x is string => !!x);
  for (const c of customers)
    for (const k of keys(c)) duplicates.set(k, (duplicates.get(k) || 0) + 1);
  const rows = customers.map((c) => {
    const visits = byId.get(c.id) || [],
      last = visits[0],
      next = c.appointments.find((a) => a.status !== "NO_SHOW"),
      touch = c.events[0];
    const missed = [
      ...new Map(
        c.appointments
          .filter((a) => a.status === "NO_SHOW")
          .map((a) => [
            a.bookingId ?? -a.id,
            a.date.toISOString().slice(0, 10),
          ]),
      ).values(),
    ];
    const m = enabled ? c.loyaltyMember : null,
      active = m?.status === "ACTIVE",
      expiry =
        m &&
        program &&
        calculateStampExpiration(
          m.lastQualifyingVisitAt,
          program.stampInactivityDays,
        );
    const stamps = active && expiry && expiry > now ? m._count.stamps : 0;
    const tags: string[] = [];
    if (!next && last) tags.push(segment(gap(today, last.day)));
    if (
      (
        m?.birthday?.monthDay || (c.preferences as Prefs | null)?.birthday
      )?.startsWith(today.slice(5, 7) + "-")
    )
      tags.push("birthday");
    if (
      active &&
      m.rewards.some((r) => dayOf(r.expiresAt) <= addTeffDays(today, 7))
    )
      tags.push("expiry");
    if (active && program && stamps === program.stampsRequired - 1)
      tags.push("stamp");
    if (!next && touch?.due && touch.due <= today) tags.push("due");
    return {
      id: c.id,
      name: c.name,
      email: c.email,
      phone: c.phone,
      bookings: c.bookings.map((b) => b.id),
      visits,
      last,
      missed,
      next,
      spend: visits.reduce((n, v) => n + (v.amount || 0), 0),
      tags,
      touch,
      blocked:
        program?.status === "ACTIVE"
          ? permission(c, touch, today, !!next)
          : "Programa inactivo",
      noOutreach: c.noOutreach,
      duplicate: keys(c).some((k) => duplicates.get(k)! > 1),
      memberSince: m ? dayOf(m.enrolledAt) : "",
      stamps,
      benefits: active ? m.rewards.length : 0,
      contacts: c.events
        .filter((e) => ["Contactada", "Agendó cita"].includes(e.kind))
        .map((e) => dayOf(e.createdAt)),
    };
  });
  return { today, rows, enabled };
}
