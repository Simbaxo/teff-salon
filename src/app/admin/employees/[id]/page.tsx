import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import InternalHeader from "@/components/InternalHeader";
import AdminNav from "@/components/AdminNav";
import { getTeffToday, addTeffDays } from "@/lib/datetime";
import { money, monday, dayLabel, dayOf } from "@/lib/sales/report";
import {
  steps,
  contracts,
  kinds,
  leaveKinds,
  remaining,
  iso,
  until,
} from "@/lib/employees/center";
import { categories } from "../directory";
import { Action, Salary, Services } from "./Actions";
const tabs = ["Perfil", "Servicios", "Compensación", "Documentos", "Ausencias"];
const card = "space-y-4 rounded-2xl bg-white p-5 shadow-sm";
const grid = "grid gap-3 sm:grid-cols-2";
const fileInput = (
  <input
    type="file"
    name="file"
    required
    accept="image/jpeg,image/png,image/webp,application/pdf"
  />
);
const status: Record<string, string> = {
  PENDING: "Pendiente",
  APPROVED: "Aprobada",
  CANCELLED: "Anulada",
  REJECTED: "Rechazada",
};
export default async function Profile({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const user = (await auth())?.user;
  if (user?.role !== "OWNER") redirect("/login");
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) notFound();
  const tab = Number((await searchParams).tab) || 0;
  if (!tabs[tab]) notFound();
  const today = getTeffToday(),
    next = addTeffDays(monday(today), 7);
  const e = await prisma.employee.findUnique({
    where: { id },
    include: {
      record: true,
      employeeServices: { include: { service: true } },
      weeklySalaryPlans: { orderBy: { effectiveWeek: "desc" } },
      ratePlans: { orderBy: { effectiveWeek: "desc" } },
      staffEvents: { orderBy: { id: "desc" }, take: 50 },
      absences: { orderBy: { start: "desc" } },
      staffFiles: {
        where: { archived: false },
        orderBy: { createdAt: "desc" },
        select: { id: true, label: true, kind: true, expires: true },
      },
      payrollEntries: {
        where: { status: { not: "PAID" } },
        select: {
          adjustments: {
            where: { type: { in: ["UNIFORM", "LOAN"] } },
            select: { type: true, amount: true },
          },
        },
      },
    },
  });
  if (!e) notFound();
  const r = e.record,
    photo = e.staffFiles.find((d) => d.kind === "Foto"),
    files = e.staffFiles.filter((d) => d.kind !== "Foto");
  const fileUrl = (key: string) =>
    "/api/admin/employees/" + id + "/record?file=" + key;
  const fixed = e.compensationType === "FIXED_WEEKLY";
  const plan = e.weeklySalaryPlans.find((p) => iso(p.effectiveWeek) <= today);
  const rate =
    e.ratePlans.find((p) => iso(p.effectiveWeek) <= today)?.rate ?? 50;
  const balance = remaining(r?.vacationDays ?? 0, e.absences);
  const adjustments = e.payrollEntries.flatMap((entry) => entry.adjustments);
  const pending = (type: string) =>
    money(
      adjustments
        .filter((a) => a.type === type)
        .reduce((sum, a) => sum + a.amount, 0),
    );
  return (
    <main className="min-h-screen bg-neutral-100 p-4 text-neutral-900 md:p-6">
      <div className="mx-auto max-w-6xl space-y-4 text-sm [&_h2]:text-lg [&_h2]:font-bold [&_label]:block [&_label]:font-medium [&_input:not([type=checkbox])]:mt-1 [&_input:not([type=checkbox])]:block [&_input:not([type=checkbox])]:w-full [&_input:not([type=checkbox])]:min-w-0 [&_input:not([type=checkbox])]:rounded-xl [&_input:not([type=checkbox])]:border [&_input:not([type=checkbox])]:border-neutral-300 [&_input:not([type=checkbox])]:p-3 [&_select]:mt-1 [&_select]:block [&_select]:w-full [&_select]:rounded-xl [&_select]:border [&_select]:border-neutral-300 [&_select]:bg-white [&_select]:p-3 [&_input]:accent-[#205943] [&_button]:cursor-pointer">
        <InternalHeader userRole="OWNER" userName={user.name} />
        <AdminNav userRole="OWNER" />
        <Link
          className="inline-block py-2 font-bold text-[#205943]"
          href="/admin/employees"
        >
          ← Volver a Personal
        </Link>
        <header className="flex items-center gap-4 rounded-2xl bg-[#205943] p-5 text-white">
          {photo ? (
            <img
              alt=""
              src={fileUrl(photo.id)}
              className="size-16 shrink-0 rounded-full object-cover"
            />
          ) : (
            <span className="grid size-16 shrink-0 place-items-center rounded-full bg-white/15 text-2xl font-bold text-[#f4d990]">
              {e.name[0]}
            </span>
          )}
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-widest text-[#f4d990]">
              {e.active ? "Activo" : "Inactivo"} ·{" "}
              {e.active && e.isBookable
                ? "Reservas habilitadas"
                : "Sin reservas nuevas"}
            </p>
            <h1 className="my-1 break-words text-2xl font-bold">{e.name}</h1>
            <p>
              {fixed
                ? "Salario semanal · " +
                  money(
                    plan
                      ? plan.basicSalary + plan.transportAllowance
                      : e.weeklySalary,
                  )
                : "Comisión · " + rate + "%"}
            </p>
          </div>
        </header>
        <nav
          aria-label="Ficha de personal"
          className="flex flex-wrap gap-1 rounded-2xl bg-white p-1 shadow-sm"
        >
          {tabs.map((name, i) => (
            <Link
              key={name}
              prefetch={false}
              href={"?tab=" + i}
              aria-current={tab === i ? "page" : undefined}
              className={
                "flex-auto rounded-xl px-3 py-3 text-center font-bold " +
                (i === tab
                  ? "bg-[#205943] text-white shadow-[inset_0_-3px_0_#e5c780]"
                  : "hover:bg-emerald-50")
              }
            >
              {name}
            </Link>
          ))}
        </nav>
        <section key={tab} className="space-y-4">
          {tab === 0 && (
            <>
              <div className={card}>
                <h2>Datos personales</h2>
                <Action id={id} action="profile" label="Guardar perfil">
                  <input
                    type="hidden"
                    name="version"
                    value={r?.updatedAt.toISOString() ?? ""}
                  />
                  <div className={grid}>
                    <label>
                      Teléfono
                      <input type="tel" name="phone" defaultValue={r?.phone} />
                    </label>
                    <label>
                      Correo electrónico
                      <input
                        type="email"
                        name="email"
                        defaultValue={r?.email}
                      />
                    </label>
                    <label>
                      Dirección
                      <input name="address" defaultValue={r?.address} />
                    </label>
                    <label>
                      Tipo de contrato
                      <select name="contract" defaultValue={r?.contract}>
                        {contracts.map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Inicio de vinculación
                      <input
                        type="date"
                        name="started"
                        defaultValue={r?.started ? iso(r.started) : ""}
                      />
                    </label>
                    <label>
                      Fin de vinculación
                      <input
                        type="date"
                        name="ended"
                        defaultValue={r?.ended ? iso(r.ended) : ""}
                      />
                    </label>
                    <label>
                      Contacto de emergencia
                      <input name="contact" defaultValue={r?.contact} />
                    </label>
                    <label>
                      Teléfono de emergencia
                      <input
                        name="emergencyPhone"
                        type="tel"
                        defaultValue={r?.emergencyPhone}
                      />
                    </label>
                  </div>
                  <p className="text-neutral-600">
                    Las fechas son informativas. La activación y las reservas se
                    gestionan desde Personal.
                  </p>
                  <label>
                    Notas privadas del administrador
                    <textarea
                      name="notes"
                      defaultValue={r?.notes}
                      maxLength={3000}
                      className="mt-1 block w-full rounded-xl border border-neutral-300 p-3"
                    />
                  </label>
                  <details className="rounded-xl border border-neutral-200 p-4">
                    <summary className="cursor-pointer font-bold text-[#205943]">
                      Ingreso y retiro · {r?.checklist.length ?? 0}/
                      {steps.length}
                    </summary>
                    <div className={grid}>
                      {steps.map((s) => (
                        <label className="pt-3" key={s}>
                          <input
                            type="checkbox"
                            name="checklist"
                            value={s}
                            defaultChecked={r?.checklist.includes(s)}
                          />{" "}
                          {s}
                        </label>
                      ))}
                    </div>
                  </details>
                  <details className="rounded-xl border border-neutral-200 p-4">
                    <summary className="cursor-pointer font-bold text-[#205943]">
                      Vacaciones y saldos manuales
                    </summary>
                    <p className="my-3 text-neutral-600">
                      Registra el cupo total antes de restar las vacaciones
                      aprobadas aquí. Los saldos son de referencia y no generan
                      descuentos en Nómina.
                    </p>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <label>
                        Cupo de vacaciones (días)
                        <input
                          type="number"
                          min="0"
                          name="vacationDays"
                          required
                          defaultValue={r?.vacationDays ?? 0}
                        />
                      </label>
                      <label>
                        Saldo de préstamos (COP)
                        <input
                          type="number"
                          min="0"
                          name="loanBalance"
                          defaultValue={r?.loanBalance ?? ""}
                        />
                      </label>
                      <label>
                        Saldo de uniforme (COP)
                        <input
                          type="number"
                          min="0"
                          name="uniformBalance"
                          defaultValue={r?.uniformBalance ?? ""}
                        />
                      </label>
                    </div>
                  </details>
                </Action>
              </div>
              <div className={card}>
                <h2>Foto de perfil</h2>
                <Action id={id} action="file" label="Guardar foto">
                  <input type="hidden" name="kind" value="Foto" />
                  <input
                    type="file"
                    required
                    name="file"
                    accept="image/jpeg,image/png,image/webp"
                  />
                  <p>JPG, PNG o WebP · Hasta 4 MB</p>
                </Action>
                {photo && (
                  <Action
                    id={id}
                    action="archive"
                    label="Archivar foto"
                    danger
                    confirm="¿Retirar la foto del perfil?"
                  >
                    <input type="hidden" name="id" value={photo.id} />
                  </Action>
                )}
              </div>
              <details className={card}>
                <summary className="cursor-pointer font-bold">
                  Actividad reciente · Últimos 50 cambios
                </summary>
                {!e.staffEvents.length && <p>Sin cambios registrados.</p>}
                {e.staffEvents.map((ev) => (
                  <p key={ev.id}>
                    {ev.createdAt.toLocaleString("es-CO", {
                      timeZone: "America/Bogota",
                    })}{" "}
                    · {ev.actor} · {ev.action}
                  </p>
                ))}
              </details>
            </>
          )}
          {tab === 1 && (
            <div className={card}>
              <h2>Servicios y competencias</h2>
              {fixed ? (
                <p>El personal con salario fijo no recibe reservas.</p>
              ) : (
                <>
                  <Services id={id} />
                  {!e.employeeServices.length && (
                    <p>Sin servicios asignados.</p>
                  )}
                  {e.employeeServices.map(({ service: s }) => (
                    <p className="border-t border-neutral-100 pt-3" key={s.id}>
                      {categories[s.category] ?? s.category} ·{" "}
                      <strong>{s.nameEs}</strong>
                      {!s.active && " · Inactivo"}
                    </p>
                  ))}
                </>
              )}
            </div>
          )}
          {tab === 2 && (
            <>
              <div className={card}>
                <h2>Historial de compensación</h2>
                {fixed
                  ? e.weeklySalaryPlans.map((p) => (
                      <p key={iso(p.effectiveWeek)}>
                        {dayLabel(iso(p.effectiveWeek))} · Básico{" "}
                        {money(p.basicSalary)} + transporte{" "}
                        {money(p.transportAllowance)}{" "}
                        {iso(p.effectiveWeek) > today ? "· Programado" : ""}
                      </p>
                    ))
                  : e.ratePlans.map((p) => (
                      <p key={iso(p.effectiveWeek)}>
                        {dayLabel(iso(p.effectiveWeek))} · Comisión {p.rate}%{" "}
                        {iso(p.effectiveWeek) > today ? "· Programado" : ""}
                      </p>
                    ))}
                <p className="text-neutral-600">
                  {fixed
                    ? "Salario base registrado · " +
                      money(e.weeklySalary) +
                      (e.salaryStartDate
                        ? " · Inicio de nómina " + dayOf(e.salaryStartDate)
                        : " · Inicio de nómina pendiente")
                    : "Comisión inicial · 50%"}
                </p>
              </div>
              {e.active && (
                <div className={card}>
                  <h2>Programar cambio</h2>
                  <p>
                    Aplica desde un lunes futuro. No modifica ventas ni nóminas
                    anteriores.
                  </p>
                  <Action
                    id={id}
                    action="plan"
                    label="Programar cambio"
                    confirm="¿Confirmas el nuevo plan para las próximas semanas?"
                  >
                    <label>
                      Semana de inicio
                      <input
                        type="date"
                        required
                        min={next}
                        step={7}
                        name="week"
                        defaultValue={next}
                      />
                    </label>
                    {fixed ? (
                      <Salary />
                    ) : (
                      <label>
                        Comisión (%)
                        <input
                          type="number"
                          min={1}
                          max={100}
                          required
                          name="rate"
                          defaultValue={rate}
                        />
                      </label>
                    )}
                    <label>
                      <input
                        type="checkbox"
                        required
                        name="confirm"
                        value="yes"
                      />{" "}
                      Revisé la fecha y los valores.
                    </label>
                  </Action>
                </div>
              )}
              <div className={card}>
                <h2>Préstamos y uniforme</h2>
                <p>
                  Saldos manuales · Préstamos{" "}
                  {r?.loanBalance == null
                    ? "sin registrar"
                    : money(r.loanBalance)}{" "}
                  · Uniforme{" "}
                  {r?.uniformBalance == null
                    ? "sin registrar"
                    : money(r.uniformBalance)}
                </p>
                <p>
                  Descuentos en nóminas sin pagar · Préstamos {pending("LOAN")}{" "}
                  · Uniforme {pending("UNIFORM")}
                </p>
                <Link
                  href="/admin/payroll"
                  prefetch={false}
                  className="block font-bold text-[#205943]"
                >
                  Abrir Nómina →
                </Link>
              </div>
            </>
          )}
          {tab === 3 && (
            <>
              <div className={card}>
                <h2>Documentos privados</h2>
                <Action id={id} action="file" label="Subir documento">
                  <div className={grid}>
                    <label>
                      Tipo
                      <select name="kind">
                        {kinds.map((k) => (
                          <option key={k}>{k}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Nombre
                      <input required name="label" maxLength={120} />
                    </label>
                    <label>
                      Vencimiento opcional
                      <input type="date" name="expires" />
                    </label>
                    <label>Archivo · Hasta 4 MB{fileInput}</label>
                  </div>
                </Action>
                <p>
                  PDF, JPG, PNG o WebP. Avisos al administrador 30, 15 y 7 días
                  antes del vencimiento para personal activo.
                </p>
              </div>
              <div className={card}>
                <h2>Archivos · {files.length}</h2>
                {files.map((d) => (
                  <div
                    key={d.id}
                    className="flex flex-wrap items-center justify-between gap-3 border-t border-neutral-100 pt-3"
                  >
                    <div>
                      <a
                        className="font-bold text-[#205943] underline"
                        href={fileUrl(d.id)}
                        download
                      >
                        {d.label} ↓
                      </a>{" "}
                      · {d.kind}
                      {d.expires && (
                        <p
                          className={
                            until(iso(d.expires), today) <= 30
                              ? "font-semibold text-amber-800"
                              : ""
                          }
                        >
                          {iso(d.expires) < today ? "Venció" : "Vence"} el{" "}
                          {dayLabel(iso(d.expires))}
                        </p>
                      )}
                    </div>
                    <Action
                      id={id}
                      label="Archivar"
                      action="archive"
                      danger
                      confirm="¿Archivar el documento y detener sus avisos? Se conservará en almacenamiento privado."
                    >
                      <input type="hidden" name="id" value={d.id} />
                    </Action>
                  </div>
                ))}
              </div>
            </>
          )}
          {tab === 4 && (
            <>
              <div className={card}>
                <h2>Vacaciones disponibles · {balance} días</h2>
                <p>
                  Cupo registrado en Perfil · {r?.vacationDays ?? 0} días. Solo
                  se restan las vacaciones aprobadas.
                </p>
              </div>
              {e.active && (
                <div className={card}>
                  <h2>Registrar solicitud</h2>
                  <Action id={id} action="leave" label="Crear solicitud">
                    <div className={grid}>
                      <label>
                        Tipo
                        <select name="kind">
                          {leaveKinds.map((k) => (
                            <option key={k}>{k}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Días a descontar (solo vacaciones)
                        <input
                          type="number"
                          min={1}
                          max={90}
                          name="days"
                          placeholder="Indica los días de vacaciones"
                        />
                      </label>
                      <label>
                        Desde
                        <input type="date" required name="start" />
                      </label>
                      <label>
                        Hasta
                        <input type="date" required name="end" />
                      </label>
                    </div>
                    <p>
                      Al aprobar, se bloquean los días completos en Agenda. Los
                      permisos no modifican automáticamente la nómina.
                    </p>
                  </Action>
                </div>
              )}
              {e.absences.map((a) => (
                <div key={a.id} className={card}>
                  <h2>
                    {a.kind} · {status[a.status]}
                  </h2>
                  <p>
                    {dayLabel(iso(a.start))} – {dayLabel(iso(a.end))} · {a.days}{" "}
                    día(s) registrados
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {(a.status === "PENDING"
                      ? ["APPROVED", "REJECTED"]
                      : a.status === "APPROVED"
                        ? ["CANCELLED"]
                        : []
                    ).map((action) => {
                      const label =
                        action === "APPROVED"
                          ? "Aprobar y bloquear agenda"
                          : action === "CANCELLED"
                            ? "Anular y liberar agenda"
                            : "Rechazar";
                      return (
                        <Action
                          key={action}
                          id={id}
                          label={label}
                          action={action}
                          danger={action !== "APPROVED"}
                          confirm={"¿" + label + " para " + e.name + "?"}
                        >
                          <input type="hidden" name="id" value={a.id} />
                        </Action>
                      );
                    })}
                  </div>
                </div>
              ))}
            </>
          )}
        </section>
      </div>
    </main>
  );
}
