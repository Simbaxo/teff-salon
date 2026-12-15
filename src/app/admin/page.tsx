import { auth } from "@/auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import InternalHeader from "@/components/InternalHeader";
import AdminNav from "@/components/AdminNav";
import { getTeffToday } from "@/lib/datetime";
import { money, methods } from "@/lib/sales/report";
import { selection } from "@/lib/admin/summary";
import { load } from "@/lib/admin/load";
import { Metric, PeriodPicker, panel, focus } from "./OverviewControls";
import { Trend } from "./Trend";
import { ArrowUpRight, Target, CheckCircle2, ChevronRight } from "lucide-react";

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const user = (await auth())?.user;
  if (user?.role !== "OWNER") redirect("/login");
  const today = getTeffToday();
  const value = selection(today, await searchParams);
  const {
    now: n,
    prior: p,
    goal,
    requests,
    pending,
  } = await load(today, value);
  const { from, to } = value.current;
  const query = "from=" + from + "&to=" + to;
  const sales = "/sales?" + query;
  const month = new Date(today + "T12:00Z").toLocaleDateString("es-CO", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const actions = [
    ...(n.unbalanced
      ? [[`Ventas con diferencias · ${n.unbalanced}`, sales]]
      : []),
    ...(requests ? [[`Citas por confirmar hoy · ${requests}`, "/staff"]] : []),
    ...(pending
      ? [[`Gastos por revisar · ${pending}`, "/admin/expenses"]]
      : []),
    ...(n.missing
      ? [[`Semanas sin nómina · ${n.missing}`, "/admin/payroll"]]
      : []),
    ...(n.drafts
      ? [[`Semanas en borrador · ${n.drafts}`, "/admin/payroll"]]
      : []),
  ];
  return (
    <main className="min-h-screen bg-[#f5f6f4] p-3 text-neutral-900 sm:p-6">
      <div className="mx-auto max-w-6xl space-y-4">
        <InternalHeader userRole={user.role} userName={user.name} />
        <AdminNav userRole={user.role} />
        <section className="pt-3">
          <p className="mb-2 text-xs font-bold uppercase tracking-[.18em] text-[#205943]">
            TEFF · Administración
          </p>
          <PeriodPicker value={value} today={today} />
        </section>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <Metric
            label="Ventas de servicios"
            value={n.sales}
            prior={p.sales}
            hero
            href={sales}
          />
          <Metric
            label="Utilidad estimada"
            value={n.estimatedProfit}
            prior={p.estimatedProfit}
            href="#resultado"
          />
          <Metric
            label="Gastos aprobados"
            value={n.operatingExpenses}
            prior={p.operatingExpenses}
            href="#resultado"
          />
          <Metric
            label="Comisiones"
            value={n.technicianCommissions}
            prior={p.technicianCommissions}
            href={"/admin/technicians?range=CUSTOM&" + query}
          />
          <Metric
            label="Ticket promedio"
            value={n.average}
            prior={p.average}
            href={sales}
          />
          <Metric
            label="Clientes únicos"
            count
            value={n.customers}
            prior={p.customers}
            href={sales}
          />
        </div>
        {!!(n.missing || n.drafts || p.missing || p.drafts) && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
            Nómina incompleta o provisional en{" "}
            {n.missing || n.drafts
              ? p.missing || p.drafts
                ? "ambos períodos"
                : "el período seleccionado"
              : "el período anterior"}
            . La utilidad incluye borradores y puede estar sobreestimada si
            faltan semanas.
          </p>
        )}
        <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
          <Trend
            points={from === to ? [...p.points, ...n.points] : n.points}
            key={query}
          />
          <div className="grid gap-4">
            <Link
              href="/receptionist/metas"
              prefetch={false}
              className={panel + " " + focus + " hover:border-[#205943]"}
            >
              <div className="flex items-center gap-2 font-bold text-[#205943]">
                <Target size={19} />
                Meta de {month}
                <ArrowUpRight size={17} className="ml-auto" />
              </div>
              {goal ? (
                <>
                  <div className="mt-3 flex flex-wrap items-baseline justify-between gap-1">
                    <span>
                      <b>{money(goal.value)}</b> de {money(goal.target)}
                    </span>
                    <b>{goal.percent}%</b>
                  </div>
                  <div className="my-3 h-2 overflow-hidden rounded-full bg-neutral-100">
                    <div
                      className="h-full bg-[#205943]"
                      style={{ width: goal.percent + "%" }}
                    />
                  </div>
                  <p className="text-sm">
                    {goal.approved
                      ? "Resultado confirmado"
                      : !goal.left
                        ? "Meta alcanzada"
                        : goal.remaining
                          ? `Faltan ${money(goal.left)} · ${money(goal.daily)} por día de apertura`
                          : "Período finalizado"}
                  </p>
                  {goal.projected !== null && !goal.approved && (
                    <p className="mt-2 text-sm text-neutral-600">
                      Proyección al cierre · <b>{money(goal.projected)}</b>
                    </p>
                  )}
                </>
              ) : (
                <p className="mt-3 text-sm">Configurar meta de ventas</p>
              )}
            </Link>
            <section className={panel}>
              <h2 className="font-bold">Por revisar</h2>
              {actions.length ? (
                actions.map(([text, url]) => (
                  <Link
                    key={text}
                    href={url}
                    prefetch={false}
                    className="flex min-h-11 items-center justify-between border-b border-neutral-100 text-sm font-semibold text-[#205943] last:border-0 hover:underline"
                  >
                    {text}
                    <ChevronRight size={16} />
                  </Link>
                ))
              ) : (
                <p className="mt-2 flex items-center gap-2 text-sm text-[#205943]">
                  <CheckCircle2 size={17} />
                  Todo al día
                </p>
              )}
            </section>
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <section
            id="resultado"
            className={
              panel + " scroll-mt-4 target:ring-2 target:ring-[#205943]"
            }
          >
            <h2 className="mb-2 text-lg font-bold">Resultado del período</h2>
            <Line
              label={`Servicios · ${n.count} ${n.count === 1 ? "venta" : "ventas"}`}
              amount={n.sales}
            />
            <Line label="Comisiones" amount={-n.technicianCommissions} />
            <Line label="Salarios fijos" amount={-n.fixedSalaries} />
            <Line label="Bonificaciones" amount={-n.payrollBonuses} />
            <Line label="Gastos aprobados" amount={-n.operatingExpenses} />
            <Line
              label={
                "Utilidad estimada" +
                (n.sales
                  ? " · " + n.profitMargin.toLocaleString("es-CO") + "%"
                  : "")
              }
              amount={n.estimatedProfit}
              bold
            />
            <Link
              className="inline-flex min-h-11 items-center font-semibold text-[#205943] hover:underline"
              href="/admin/expenses"
            >
              Abrir Finanzas ↗
            </Link>
          </section>
          <section className={panel}>
            <h2 className="mb-2 text-lg font-bold">Conciliación de pagos</h2>
            {Object.entries(methods).map(([k, l]) => (
              <Line key={k} label={l} amount={n.byMethod[k]} />
            ))}
            <Line label="Total registrado" amount={n.paid} bold />
            <Line
              label="Servicios y propinas recibidas por TEFF"
              amount={n.sales + n.tips - n.cashTips}
            />
            <Line label="Diferencia" amount={n.difference} bold />
            <p className="mt-2 text-xs leading-5 text-neutral-600">
              Propinas totales {money(n.tips)} · En efectivo {money(n.cashTips)}{" "}
              · Recargo Bold {money(n.fees)}. Las propinas en efectivo y el
              recargo no entran en la conciliación.
            </p>
            <Link
              href={sales}
              className="inline-flex min-h-11 items-center font-semibold text-[#205943] hover:underline"
            >
              Ver ventas ↗
            </Link>
          </section>
        </div>
        <p className="pb-4 text-xs text-neutral-600">
          Valores en COP · Hora de Medellín · Clientes únicos por perfil. Las
          visitas bajo un mismo perfil sin cita cuentan como un solo cliente.
        </p>
      </div>
    </main>
  );
}
function Line({
  label,
  amount,
  bold = false,
}: {
  label: string;
  amount: number;
  bold?: boolean;
}) {
  return (
    <div
      className={
        "flex flex-wrap justify-between gap-1 border-b border-neutral-100 py-2 text-sm " +
        (bold ? "font-bold text-[#205943]" : "text-neutral-700")
      }
    >
      <span>{label}</span>
      <span className="tabular-nums">{money(amount || 0)}</span>
    </div>
  );
}
