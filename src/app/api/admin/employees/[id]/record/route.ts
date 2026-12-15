import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { getTeffToday, getTeffDayStart } from "@/lib/datetime";
import { lockPayrollWeek } from "@/lib/payroll/period-lock";
import { validatePayrollWeek } from "@/lib/payroll/review-validation";
import { triggerGoogleCalendarSync } from "@/lib/google-calendar/trigger-sync";
import {
  StaffError,
  contracts,
  kinds,
  leaveKinds,
  steps,
  remaining,
  parseDay,
  until,
  requireStaff as check,
} from "@/lib/employees/center";
import { decideLeave } from "@/lib/employees/leave";
import { saveFile, readFile } from "@/lib/employees/files";

type Context = { params: Promise<{ id: string }> };
const fail = (error: string, status = 400) =>
  Response.json({ error }, { status });
async function owner(ctx: Context) {
  const user = (await auth())?.user;
  const employeeId = Number((await ctx.params).id);
  if (
    user?.role !== "OWNER" ||
    !Number.isSafeInteger(employeeId) ||
    employeeId < 1 ||
    employeeId > 2147483647
  )
    return null;
  return { employeeId, actor: user.name || "Administrador" };
}
export async function GET(req: Request, ctx: Context) {
  const access = await owner(ctx);
  if (!access) return fail("Acceso restringido.", 403);
  const id = new URL(req.url).searchParams.get("file");
  if (!id) return fail("Archivo inválido.");
  const doc = await prisma.staffFile.findFirst({
    where: { id, employeeId: access.employeeId, archived: false },
  });
  if (!doc) return fail("Archivo no encontrado.", 404);
  try {
    return await readFile(doc);
  } catch {
    return fail("Archivo no disponible.", 503);
  }
}
export async function POST(req: Request, ctx: Context) {
  const access = await owner(ctx);
  if (
    !access ||
    (req.headers.get("sec-fetch-site") !== "same-origin" &&
      req.headers.get("origin") !== new URL(req.url).origin)
  )
    return fail("Acceso restringido.", 403);
  const { employeeId, actor } = access;
  if (Number(req.headers.get("content-length")) > 4200000)
    return fail("El archivo supera el límite.", 413);
  const f = await req.formData().catch(() => null);
  if (!f) return fail("Formulario inválido.");
  function field(name: string, max = 120) {
    const val = String(f?.get(name) ?? "").trim();
    check(val.length <= max);
    return val;
  }
  function amount(name: string, min = 0, max = 2147483647) {
    const str = field(name);
    const val = Number(str);
    check(
      /^\d+$/.test(str) &&
        Number.isSafeInteger(val) &&
        val >= min &&
        val <= max,
      "Revisa los valores numéricos.",
    );
    return val;
  }
  const action = String(f.get("action"));
  try {
    if (action === "file") {
      const kind = field("kind"),
        label = kind === "Foto" ? "Foto" : field("label"),
        expires =
          kind !== "Foto" && field("expires")
            ? parseDay(field("expires"))
            : null;
      check((kinds.includes(kind) || kind === "Foto") && label);
      const file = f.get("file");
      check(
        file instanceof File && file.size > 0 && file.size <= 4000000,
        "Selecciona un archivo de hasta 4 MB.",
      );
      if (
        !(await prisma.employee.findUnique({
          where: { id: employeeId },
          select: { id: true },
        }))
      )
        return fail("Empleado no encontrado.", 404);
      await saveFile(file, { kind, label, expires, employeeId }, actor);
      return Response.json({ ok: true });
    }
    await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(73421,${employeeId}::int)::text`;
        const e = await tx.employee.findUniqueOrThrow({
          where: { id: employeeId },
          include: { record: true },
        });
        let message = "";
        if (action === "profile") {
          check(
            (e.record?.updatedAt.toISOString() ?? "") === field("version"),
            "El perfil cambió. Actualiza antes de editar.",
          );
          const started = field("started") ? parseDay(field("started")) : null,
            ended = field("ended") ? parseDay(field("ended")) : null;
          check(
            !ended || (started && ended >= started),
            "Revisa las fechas de vinculación.",
          );
          const contract = field("contract");
          check(contracts.includes(contract));
          const checklist = f.getAll("checklist").map(String);
          check(
            checklist.length <= steps.length &&
              checklist.every((item) => steps.includes(item)),
          );
          const vacationDays = amount("vacationDays", 0, 9999);
          check(
            remaining(
              vacationDays,
              await tx.staffLeave.findMany({
                where: { employeeId, status: "APPROVED" },
              }),
            ) >= 0,
            "El cupo no puede ser inferior a los días aprobados.",
          );
          const info = {
            started,
            ended,
            contract,
            checklist,
            vacationDays,
            phone: field("phone", 40),
            email: field("email", 254),
            address: field("address", 240),
            contact: field("contact"),
            emergencyPhone: field("emergencyPhone", 40),
            notes: field("notes", 3000),
            loanBalance: field("loanBalance") ? amount("loanBalance") : null,
            uniformBalance: field("uniformBalance")
              ? amount("uniformBalance")
              : null,
          };
          await tx.employeeRecord.upsert({
            where: { employeeId },
            update: info,
            create: { ...info, employeeId },
          });
          message = "Perfil actualizado";
        } else if (action === "plan") {
          const week = field("week"),
            start = validatePayrollWeek(week);
          check(
            e.active &&
              start &&
              week > getTeffToday() &&
              week < "2100-01-01" &&
              field("confirm") === "yes",
            "Elige un lunes futuro y confirma el cambio.",
          );
          await lockPayrollWeek(tx, start);
          check(
            !(await tx.payrollPeriod.findFirst({
              where: { startDate: { gte: start } },
              select: { id: true },
            })),
            "Ya hay nómina preparada para esa fecha o después.",
          );
          if (e.compensationType === "COMMISSION") {
            const rate = amount("rate", 1, 100);
            check(
              !(await tx.commissionPlan.findFirst({
                where: { employeeId, effectiveWeek: { gte: start } },
              })),
              "Ya existe un cambio para esa semana o después.",
            );
            await tx.commissionPlan.create({
              data: { employeeId, effectiveWeek: start, rate },
            });
            message = "Comisión del " + rate + "% desde " + week;
          } else {
            const basicSalary = amount("basicSalary", 13),
              transportAllowance = amount("transportAllowance");
            check(basicSalary + transportAllowance <= 2147483647);
            check(
              !(await tx.weeklySalaryPlan.findFirst({
                where: { employeeId, effectiveWeek: { gte: start } },
              })),
              "Ya existe un plan para esa semana o después.",
            );
            check(
              !e.salaryStartDate || e.salaryStartDate <= getTeffDayStart(week),
              "La fecha es anterior al inicio de nómina.",
            );
            if (!e.salaryStartDate)
              await tx.employee.update({
                where: { id: employeeId },
                data: { salaryStartDate: getTeffDayStart(week) },
              });
            await tx.weeklySalaryPlan.create({
              data: {
                employeeId,
                effectiveWeek: start,
                basicSalary,
                transportAllowance,
              },
            });
            message = "Plan salarial desde " + week;
          }
        } else if (action === "leave") {
          const kind = field("kind"),
            start = parseDay(field("start")),
            end = parseDay(field("end"));
          const span = until(field("end"), field("start")) + 1;
          check(
            e.active && leaveKinds.includes(kind) && span >= 1 && span <= 90,
            "Selecciona entre 1 y 90 días.",
          );
          const days = kind === "Vacaciones" ? amount("days", 1, span) : span;
          check(
            !(await tx.staffLeave.findFirst({
              where: {
                employeeId,
                status: { in: ["PENDING", "APPROVED"] },
                start: { lte: end },
                end: { gte: start },
              },
            })),
            "Ya hay una solicitud para estas fechas.",
          );
          await tx.staffLeave.create({
            data: { employeeId, kind, start, end, days },
          });
          message = "Solicitud de ausencia · " + kind;
        } else if (["APPROVED", "CANCELLED", "REJECTED"].includes(action)) {
          message = await decideLeave(tx, employeeId, field("id"), action);
        } else if (action === "archive") {
          const changed = await tx.staffFile.updateMany({
            where: { id: field("id"), employeeId, archived: false },
            data: { archived: true },
          });
          check(changed.count === 1);
          message = "Archivo retirado del perfil";
        } else check(false);
        await tx.staffEvent.create({
          data: { employeeId, actor, action: message },
        });
      },
      { isolationLevel: "Serializable", timeout: 20000 },
    );
    if (
      ["APPROVED", "CANCELLED"].includes(action) &&
      process.env.TEFF_GOOGLE_CALENDAR_QUEUE_ENABLED === "true"
    )
      triggerGoogleCalendarSync();
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof StaffError) return fail(error.message, 409);
    return fail(
      "No se pudo completar el cambio. Actualiza el perfil y revisa los datos.",
      500,
    );
  }
}
