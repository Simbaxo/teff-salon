import { createHash } from "node:crypto";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { canManageStaff } from "@/lib/auth-roles";
import { getTeffToday } from "@/lib/datetime";
import { normalizePhoneNumber } from "@/lib/phone";
import { isValidBirthdayMonthDay } from "@/lib/loyalty/birthday";
import { isLoyaltyAuthEnabled } from "@/lib/loyalty/auth-enabled";
import { validDate } from "@/lib/sales/report";
import {
  fields,
  outcomes,
  permission,
  similar,
  type Prefs,
} from "@/lib/customers/care";
class Conflict extends Error {}
function check(
  x: unknown,
  message = "Datos inválidos. Actualiza la página.",
): asserts x {
  if (!x) throw new Conflict(message);
}
function clean(x: unknown, max = 100) {
  check(typeof x === "string" && x.length <= max);
  return x.trim();
}
const identity = (c: {
  id: number;
  name: string;
  phone: string | null;
  email: string | null;
}) => ({ id: c.id, name: c.name, phone: c.phone, email: c.email });
export async function POST(req: Request) {
  const user = (await auth())?.user,
    actorId = Number(user?.id);
  if (
    !user ||
    !canManageStaff(user.role) ||
    !Number.isSafeInteger(actorId) ||
    !req.headers.get("content-type")?.startsWith("application/json") ||
    req.headers.get("sec-fetch-site") === "cross-site"
  )
    return Response.json({ error: "Sin acceso" }, { status: 403 });
  try {
    const b = await req.json().catch(() => null);
    check(Number.isSafeInteger(b?.id) && b.id > 0);
    const today = getTeffToday();
    const result = await prisma.$transaction(
      async (tx) => {
        const actor = await tx.user.findUnique({ where: { id: actorId } });
        check(actor?.active && actor.role === user.role, "Sesión no válida");
        const load = (id: number) =>
          tx.customer.findUnique({
            where: { id },
            include: {
              loyaltyMember: {
                select: {
                  verifiedPhone: true,
                  status: true,
                  phoneVerifiedAt: true,
                  termsVersion: true,
                  privacyPolicyVersion: true,
                  termsAcceptedAt: true,
                  privacyPolicyAcceptedAt: true,
                  whatsappConsent: true,
                  birthday: { select: { monthDay: true } },
                },
              },
              events: {
                orderBy: { id: "desc" },
                select: { id: true, kind: true, createdAt: true, due: true },
              },
              appointments: {
                orderBy: { id: "asc" },
                select: {
                  id: true,
                  status: true,
                  date: true,
                  bookingId: true,
                  saleAppointments: { select: { saleId: true } },
                },
              },
              bookings: {
                orderBy: { id: "asc" },
                select: {
                  id: true,
                  appointments: { select: { customerId: true } },
                },
              },
            },
          });
        const c = await load(b.id);
        check(c, "Cliente no encontrado");
        const customerId = c.id;
        const latest = c.events.find(
          (e) => outcomes.includes(e.kind) || e.kind === "Inicio",
        );
        const current = (c.preferences || {}) as Prefs;
        if (b.action === "prefs") {
          check(
            JSON.stringify(
              Object.keys(fields).map((k) => current[k as keyof Prefs] || ""),
            ) === b.version,
            "Las preferencias cambiaron. Actualiza la página.",
          );
          const prefs: Prefs = {};
          for (const k of Object.keys(fields) as (keyof Prefs)[]) {
            prefs[k] = clean(b.values?.[k] ?? "", k === "notes" ? 1000 : 150);
          }
          if (c.loyaltyMember?.birthday) delete prefs.birthday;
          check(
            !prefs.birthday || isValidBirthdayMonthDay(prefs.birthday),
            "Usa MM-DD con una fecha válida",
          );
          await tx.customer.update({
            where: { id: customerId },
            data: { preferences: prefs },
          });
          await tx.customerEvent.create({
            data: {
              customerId,
              actorId,
              kind: "Preferencias",
              note: "Preferencias actualizadas",
            },
          });
          return { ok: true };
        }
        if (b.action === "touch" || b.action === "start") {
          check(
            (latest?.id || 0) === b.version,
            "Otra persona ya gestionó este seguimiento. Actualiza la página.",
          );
          const start = b.action === "start",
            kind = start ? "Inicio" : clean(b.kind);
          check(start || outcomes.includes(kind));
          const due = kind === "Contactar después" ? clean(b.due) : null;
          if (due !== null)
            check(validDate(due) && due > today, "Elige una fecha futura");
          const booked = c.appointments.some(
            (a) =>
              !["COMPLETED", "CANCELLED", "NO_SHOW"].includes(a.status) &&
              a.date >= new Date(today),
          );
          if (kind !== "No contactar") {
            const reason = permission(c, latest, today, booked);
            check(
              !reason || (!start && reason === "Ya gestionado hoy"),
              reason,
            );
            check(
              isLoyaltyAuthEnabled() &&
                (await tx.loyaltyProgram.findUnique({ where: { id: 1 } }))
                  ?.status === "ACTIVE",
              "Programa inactivo",
            );
          }
          if (kind === "No contactar")
            await tx.customer.update({
              where: { id: customerId },
              data: { noOutreach: true },
            });
          const event = await tx.customerEvent.create({
            data: {
              customerId,
              actorId,
              kind,
              note: start
                ? "WhatsApp preparado. Envío sin confirmar."
                : clean(b.note || "", 500),
              due,
            },
          });
          return {
            version: event.id,
            phone: start ? normalizePhoneNumber(c.phone || "") : null,
            name: c.name,
          };
        }
        check(actor.role === "OWNER", "Solo administración");
        const reason = clean(b.reason, 500);
        check(
          reason.length >= 5,
          "Indica el motivo del cambio (mínimo 5 caracteres)",
        );
        const safe = async (x: typeof c) => {
          check(!x.loyaltyMember, "Perfil protegido por TEFF Rewards");
          check(
            x.appointments.every((a) =>
              ["COMPLETED", "CANCELLED", "NO_SHOW"].includes(a.status),
            ),
            "Hay citas abiertas",
          );
          check(
            !(await tx.whatsAppNotification.count({
              where: {
                OR: [
                  { appointmentId: { in: x.appointments.map((a) => a.id) } },
                  { bookingId: { in: x.bookings.map((v) => v.id) } },
                ],
                status: { in: ["PENDING", "PROCESSING", "FAILED"] },
              },
            })),
            "Hay notificaciones pendientes",
          );
        };
        if (b.action === "edit") {
          check(
            JSON.stringify(identity(c)) === b.version,
            "Los datos cambiaron. Actualiza la página.",
          );
          const name = clean(b.name),
            email = clean(b.email, 254) || null,
            raw = clean(b.phone),
            phone = raw ? normalizePhoneNumber(raw) : null;
          check(
            name.length >= 2 &&
              (!email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) &&
              (!raw || (phone && /^[+\d ().-]+$/.test(raw))),
            "Verifica nombre, correo y teléfono",
          );
          if (phone !== c.phone) {
            await safe(c);
            if (phone)
              check(
                !(await tx.loyaltyMember.findUnique({
                  where: { verifiedPhone: phone },
                })),
                "Teléfono protegido por Rewards",
              );
          }
          const updated = await tx.customer.update({
            where: { id: customerId },
            data: { name, email, phone },
          });
          await tx.customerEvent.create({
            data: {
              actorId,
              customerId,
              kind: "Corrección",
              note: reason,
              audit: { antes: identity(c), despues: identity(updated) },
            },
          });
          return { ok: true };
        }
        check(
          b.action === "merge" &&
            Number.isSafeInteger(b.other) &&
            b.other !== customerId,
        );
        const other = await load(b.other);
        check(other && similar(c, other), "Los perfiles no coinciden");
        for (const x of [c, other]) {
          await safe(x);
          check(
            x.bookings.every((v) =>
              v.appointments.every((a) => a.customerId === x.id),
            ) &&
              x.appointments.every(
                (a) =>
                  !a.bookingId || x.bookings.some((v) => v.id === a.bookingId),
              ),
            "Reserva compartida",
          );
          const sales = x.appointments.flatMap((a) =>
            a.saleAppointments.map((l) => l.saleId),
          );
          check(
            !(await tx.saleAppointment.count({
              where: {
                saleId: { in: sales },
                appointment: { customerId: { not: x.id } },
              },
            })),
            "Venta compartida",
          );
        }
        check(
          !other.phone ||
            (normalizePhoneNumber(other.phone) &&
              normalizePhoneNumber(other.phone) ===
                normalizePhoneNumber(c.phone || "")),
          "Conserva el perfil con teléfono. No se combinan números distintos.",
        );
        check(
          !other.email || other.email.toLowerCase() === c.email?.toLowerCase(),
          "Conserva el correo original o revisa las diferencias",
        );
        check(
          !other.preferences || !c.preferences,
          "Revisa las preferencias en ambos perfiles",
        );
        const token = createHash("sha256")
          .update(JSON.stringify([c, other, reason]))
          .digest("hex");
        if (!b.token)
          return {
            token,
            preview: [c, other].map((x) => ({
              ...identity(x),
              citas: x.appointments.length,
              reservas: x.bookings.length,
              historial: x.events.length,
              bloqueo: x.noOutreach,
            })),
          };
        check(
          token === b.token,
          "Los datos cambiaron. Repite la vista previa.",
        );
        await tx.customer.update({
          where: { id: customerId },
          data: {
            noOutreach: c.noOutreach || other.noOutreach,
            preferences:
              current && c.preferences
                ? current
                : (other.preferences as Prefs) || undefined,
          },
        });
        await tx.appointment.updateMany({
          where: { customerId: other.id },
          data: { customerId },
        });
        await tx.booking.updateMany({
          where: { customerId: other.id },
          data: { customerId },
        });
        await tx.customerEvent.updateMany({
          where: { customerId: other.id },
          data: { customerId },
        });
        await tx.customerEvent.create({
          data: {
            actorId,
            customerId,
            kind: "Unificación",
            note: reason,
            audit: {
              conservado: identity(c),
              integrado: identity(other),
              citas: other.appointments.map((a) => a.id),
              reservas: other.bookings.map((a) => a.id),
              eventos: other.events.map((e) => e.id),
            },
          },
        });
        await tx.customer.delete({ where: { id: other.id } });
        return { ok: true };
      },
      { isolationLevel: "Serializable" },
    );
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return Response.json(
      {
        error:
          e instanceof Conflict
            ? e.message
            : "No se guardó. Revisa si el teléfono ya existe o actualiza la página.",
      },
      { status: 409 },
    );
  }
}
