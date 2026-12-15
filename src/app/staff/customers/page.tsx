import { btn, primary, field, tabBar, customerTab } from "./customer-controls";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { auth } from "@/auth";
import { canManageStaff } from "@/lib/auth-roles";
import InternalHeader from "@/components/InternalHeader";
import { directory } from "@/lib/customers/directory";
import { segments, search, metrics } from "@/lib/customers/care";
import { getStaffServiceCategory } from "@/lib/services/staff-category-style";
import { money, dayLabel, dayOf } from "@/lib/sales/report";
import { normalizePhoneNumber } from "@/lib/phone";
import { addTeffDays } from "@/lib/datetime";
import CustomerSearchForm from "./CustomerSearchForm";
import { Follow } from "./CareActions";
const panel =
    "rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm sm:p-5",
  base = "/staff/customers";
type Data = Awaited<ReturnType<typeof directory>>;
export default async function Customers({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[]>>;
}) {
  const user = (await auth())?.user;
  if (!user) redirect("/login");
  if (!canManageStaff(user.role)) notFound();
  const owner = user.role === "OWNER";
  const p: Record<string, string> = {};
  for (const [k, v] of Object.entries(await searchParams))
    if (typeof v === "string" && v && /^[a-z]+$/.test(k))
      p[k] = v.slice(0, 100);
  if (p.tab === "stats" && !owner) notFound();
  const { rows, today, enabled } = await directory(),
    follow = p.tab === "follow",
    month = today.slice(0, 7);
  const tabs = [
    ["", "Clientes"],
    ["follow", "Seguimiento"],
    ...(owner ? [["stats", "Estadísticas"]] : []),
  ];
  const activeTab = follow ? "follow" : p.tab === "stats" ? "stats" : "";
  const stats = [
    ["Clientes", rows.length],
    [
      "Primera visita este mes",
      rows.filter((r) => r.visits.at(-1)?.day.startsWith(month)).length,
    ],
    ["Recurrentes", rows.filter((r) => r.visits.length > 1).length],
    ...(enabled
      ? [["TEFF Rewards", rows.filter((r) => r.memberSince).length]]
      : []),
  ];
  const group = p.group || "return";
  const filtered = rows
    .filter((r) => {
      if (follow && group !== "all" && !r.tags.includes(group)) return false;
      if (!search(r, p.q || "")) return false;
      if (
        (p.tech || p.category) &&
        !r.visits.some((v) =>
          v.items.some(
            (s) =>
              (!p.tech || s.tech === p.tech) &&
              (!p.category || s.category === p.category),
          ),
        )
      )
        return false;
      if (
        (p.from && (!r.last || r.last.day < p.from)) ||
        (p.to && (!r.last || r.last.day > p.to)) ||
        r.visits.length < Number(p.min || 0)
      )
        return false;
      if (p.next && !!r.next !== (p.next === "yes")) return false;
      if (
        (p.filter === "members" && !r.memberSince) ||
        (p.filter === "non-members" && r.memberSince) ||
        (p.filter === "rewards" && !r.benefits)
      )
        return false;
      if (!owner && ["missing", "duplicate"].includes(p.flag)) return false;
      if (
        (p.flag === "missed" && !r.missed.length) ||
        (p.flag === "missing" && r.phone && r.email) ||
        (p.flag === "duplicate" && !r.duplicate) ||
        (p.flag === "vip" && r.visits.length < 5) ||
        (p.flag === "ready" && r.blocked)
      )
        return false;
      return true;
    })
    .sort(
      (a, b) =>
        (p.sort === "name"
          ? a.name.localeCompare(b.name, "es")
          : p.sort === "visits"
            ? b.visits.length - a.visits.length
            : owner && p.sort === "spend"
              ? b.spend - a.spend
              : (b.last?.day || "").localeCompare(a.last?.day || "")) ||
        a.id - b.id,
    );
  const pages = Math.max(1, Math.ceil(filtered.length / 20)),
    page = Math.min(pages, Math.max(1, Math.floor(Number(p.page) || 1)));
  const items = rows.flatMap((r) => r.visits.flatMap((v) => v.items));
  function select(
    key: string,
    label: string,
    options: Record<string, string>,
    fallback = "",
  ) {
    return (
      <select
        aria-label={label}
        className={field}
        name={key}
        defaultValue={p[key] || fallback}
      >
        {!fallback && <option value="">{label}</option>}
        {Object.entries(options).map(([k, v]) => (
          <option value={k} key={k}>
            {v}
          </option>
        ))}
      </select>
    );
  }
  return (
    <main className="min-h-screen bg-neutral-100 p-3 text-neutral-900 sm:p-6">
      <div className="mx-auto max-w-5xl space-y-4">
        <InternalHeader userRole={user.role} userName={user.name} />
        <div className="pt-3">
          <p className="text-xs font-bold tracking-[.18em] text-[#205943]">
            TEFF STAFF
          </p>
          <h1 className="text-3xl font-bold tracking-tight">Clientes</h1>
        </div>
        <nav aria-label="Secciones de clientes" className={tabBar}>
          {tabs.map(([k, v]) => (
            <Link
              prefetch={false}
              className={customerTab(activeTab === k)}
              key={k}
              aria-current={activeTab === k ? "page" : undefined}
              href={k ? base + "?tab=" + k : base}
            >
              {v}
            </Link>
          ))}
        </nav>
        {p.tab === "stats" ? (
          <Analysis
            rows={rows}
            enabled={enabled}
            month={/^20\d\d-(0[1-9]|1[012])$/.test(p.month) ? p.month : month}
          />
        ) : (
          <>
            {!follow && (
              <section
                className={
                  "grid gap-2 " +
                  (enabled ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3")
                }
              >
                {stats.map(([label, n]) => (
                  <div
                    key={label}
                    className="rounded-2xl bg-white p-3 shadow-sm"
                  >
                    <p className="text-xs text-neutral-600">{label}</p>
                    <b className="text-2xl text-[#205943]">{n}</b>
                  </div>
                ))}
              </section>
            )}
            <CustomerSearchForm key={p.tab || "directory"}>
              {follow && (
                <>
                  <input type="hidden" name="tab" value="follow" />
                  {select(
                    "group",
                    "Seguimiento",
                    Object.fromEntries(
                      Object.entries(segments)
                        .filter(
                          ([k]) => enabled || !["stamp", "expiry"].includes(k),
                        )
                        .map(([k, v]) => [
                          k,
                          v +
                            " (" +
                            rows.filter(
                              (r) => k === "all" || r.tags.includes(k),
                            ).length +
                            ")",
                        ]),
                    ),
                    "return",
                  )}
                  <p className="text-sm text-neutral-600">
                    Los grupos por última visita excluyen clientes con cita.
                    Solo se prepara el mensaje. Verifica el envío en WhatsApp.
                  </p>
                </>
              )}
              <input
                name="q"
                defaultValue={p.q}
                maxLength={100}
                type="search"
                aria-label="Buscar cliente"
                placeholder="Nombre, teléfono, correo o #reserva"
                className={field}
              />
              <details
                open={
                  !!(
                    p.tech ||
                    p.category ||
                    p.min ||
                    p.from ||
                    p.to ||
                    p.next ||
                    p.flag ||
                    p.filter ||
                    p.sort
                  )
                }
              >
                <summary className="min-h-11 w-fit cursor-pointer rounded-xl border border-neutral-300 px-3 text-sm font-semibold leading-[42px] text-[#205943] hover:border-[#205943] hover:bg-emerald-50 focus-visible:outline-2 active:bg-emerald-100">
                  Filtros y orden
                </summary>
                <div className="grid gap-2 sm:grid-cols-3">
                  {select(
                    "tech",
                    "Todas las técnicas",
                    Object.fromEntries(
                      items.filter((i) => i.tech).map((i) => [i.tech, i.tech]),
                    ),
                  )}
                  {select(
                    "category",
                    "Todas las categorías",
                    Object.fromEntries(
                      items
                        .filter((i) => i.category)
                        .map((i) => [
                          i.category,
                          getStaffServiceCategory(i.category)?.label ||
                            i.category,
                        ]),
                    ),
                  )}
                  {select("next", "Próxima cita", {
                    yes: "Con cita",
                    no: "Sin cita",
                  })}
                  {enabled &&
                    select("filter", "TEFF Rewards", {
                      members: "Miembros",
                      "non-members": "Sin membresía",
                      rewards: "Con beneficios",
                    })}
                  {select("flag", "Indicadores", {
                    missed: "Con inasistencias",
                    vip: "VIP · 5+ visitas",
                    ...(follow ? { ready: "Listos para contactar" } : {}),
                    ...(owner
                      ? {
                          missing: "Datos incompletos",
                          duplicate: "Posibles duplicados",
                        }
                      : {}),
                  })}
                  {select("sort", "Última visita", {
                    name: "Nombre",
                    visits: "Más visitas",
                    ...(owner ? { spend: "Mayor gasto" } : {}),
                  })}
                  <label className="min-w-0 text-xs">
                    Visitas mínimas
                    <input
                      type="number"
                      name="min"
                      min={0}
                      defaultValue={p.min}
                      className={field}
                    />
                  </label>
                  {["from", "to"].map((k) => (
                    <label key={k} className="min-w-0 text-xs">
                      Última visita · {k === "from" ? "desde" : "hasta"}
                      <input
                        name={k}
                        type="date"
                        defaultValue={p[k]}
                        className={field}
                      />
                    </label>
                  ))}
                </div>
              </details>
            </CustomerSearchForm>
            <div className="flex items-center justify-between text-sm">
              <b>
                {filtered.length}{" "}
                {filtered.length === 1 ? "resultado" : "resultados"}
              </b>
              <a className="inline-flex min-h-11 items-center rounded-lg px-2 font-semibold text-[#205943] underline underline-offset-4 hover:bg-emerald-50 focus-visible:outline-2 active:bg-emerald-100" href={follow ? base + "?tab=follow" : base}>
                Limpiar filtros
              </a>
            </div>
            {!filtered.length && (
              <p className={panel}>No hay clientes con estos filtros.</p>
            )}
            {filtered.slice((page - 1) * 20, page * 20).map((r) => {
              const phone = normalizePhoneNumber(r.phone || "");
              return (
                <article
                  key={r.id}
                  className={panel + " space-y-3 border-l-4 border-l-[#205943]"}
                >
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#205943]">
                    <Link
                      className="break-all text-lg font-bold text-neutral-950"
                      prefetch={false}
                      href={base + "/" + r.id}
                    >
                      {r.name}
                    </Link>
                    {r.visits.length >= 5 && (
                      <span className="rounded-lg bg-amber-100 px-2 py-1 text-amber-900">
                        VIP
                      </span>
                    )}
                    {r.memberSince && (
                      <span className="rounded-lg bg-[#205943] px-2 py-1 text-amber-100">
                        TEFF Rewards · {r.stamps}{" "}
                        {r.stamps === 1 ? "sello" : "sellos"} · {r.benefits}{" "}
                        {r.benefits === 1 ? "beneficio" : "beneficios"}
                      </span>
                    )}
                    {owner && r.duplicate && <span>Revisar coincidencia</span>}
                    <span className="ml-auto">#{r.id}</span>
                  </div>
                  <div className="grid gap-2 text-sm sm:grid-cols-3">
                    <div>
                      {r.phone || "Sin teléfono"}
                      <p className="text-neutral-500">
                        {r.visits.length}{" "}
                        {r.visits.length === 1 ? "visita" : "visitas"}{" "}
                        {owner && "· " + money(r.spend)}
                      </p>
                    </div>
                    <div>
                      <b>{r.last ? dayLabel(r.last.day) : "Sin visitas"}</b>
                      <p>
                        {r.last?.items
                          .map((i) =>
                            [i.name, i.tech].filter(Boolean).join(" · "),
                          )
                          .join(", ")}
                      </p>
                    </div>
                    <div className="text-[#205943]">
                      {r.next
                        ? "Próxima · " +
                          dayLabel(r.next.date.toISOString().slice(0, 10)) +
                          " · " +
                          r.next.startTime
                        : "Sin próxima cita"}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Link
                      className={btn}
                      prefetch={false}
                      href={base + "/" + r.id}
                    >
                      Ver perfil
                    </Link>
                    <Link
                      className={primary}
                      prefetch={false}
                      href={"/staff?bookCustomerId=" + r.id}
                    >
                      Agendar
                    </Link>
                    {!follow && phone && !r.noOutreach && (
                      <a
                        className={btn}
                        href={"https://wa.me/" + phone.slice(1)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        WhatsApp
                      </a>
                    )}
                  </div>
                  {follow && (
                    <>
                      <p className="text-sm">
                        {r.touch
                          ? r.touch.kind +
                            " · " +
                            dayOf(r.touch.createdAt) +
                            " · " +
                            r.touch.actor.name
                          : "Sin contacto registrado"}
                      </p>
                      <Follow
                        key={r.touch?.id || 0}
                        id={r.id}
                        version={r.touch?.id || 0}
                        blocked={r.blocked}
                        stopped={r.noOutreach}
                      />
                    </>
                  )}
                </article>
              );
            })}
            <nav className="flex items-center justify-center gap-4">
              {[page - 1, page + 1].map(
                (n) =>
                  n > 0 &&
                  n <= pages && (
                    <Link
                      key={n}
                      prefetch={false}
                      className={btn}
                      href={
                        base +
                        "?" +
                        new URLSearchParams({ ...p, page: String(n) })
                      }
                    >
                      {n < page ? "Anterior" : "Siguiente"}
                    </Link>
                  ),
              )}
              <span>
                {page} / {pages}
              </span>
            </nav>
          </>
        )}
      </div>
    </main>
  );
}
function Analysis({
  rows,
  month,
  enabled,
}: Pick<Data, "rows" | "enabled"> & { month: string }) {
  const data = metrics(rows, month),
    prev = metrics(rows, addTeffDays(month + "-01", -1).slice(0, 7));
  return (
    <section className="space-y-4">
      <form className="flex flex-wrap gap-2">
        <input type="hidden" name="tab" value="stats" />
        <input
          className="min-h-11 min-w-0 max-w-full rounded-xl border border-neutral-300 bg-white px-3 focus:outline-[#205943]"
          aria-label="Mes"
          type="month"
          name="month"
          defaultValue={month}
        />
        <button className={primary}>Comparar</button>
        <a href={"/api/customers/export?month=" + month} className={btn}>
          Excel ↓
        </a>
      </form>
      <p className="text-sm">
        Mes completo o en curso frente al mes anterior. Cada visita se cuenta
        una vez. El ticket excluye ventas compartidas o sin verificar.
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {Object.entries(data.values)
          .filter(([k]) => enabled || !k.includes("Rewards"))
          .map(([k, v]) => {
            const before = prev.values[k as keyof typeof prev.values],
              format = k.includes("Ticket") ? money : (n: number) => String(n);
            return (
              <div key={k} className={panel}>
                <p className="text-sm">{k}</p>
                <b className="text-xl text-[#205943]">{format(v)}</b>
                <p className="text-xs">Anterior · {format(before)}</p>
                <meter
                  className="mt-2 w-full"
                  aria-label={k}
                  value={v}
                  max={Math.max(1, v, before)}
                />
              </div>
            );
          })}
      </div>
      <p className="text-xs">
        Recurrentes tienen visitas anteriores al mes. Regresos tras contacto
        cuentan visitas de 1 a 30 días después de contactar. Inasistencia se
        calcula sobre visitas completadas y ausencias.
      </p>
      {(["amount", "count"] as const).map((key) => (
        <details key={key} className={panel}>
          <summary className="cursor-pointer font-bold">
            Top 10 · {key === "amount" ? "Gasto" : "Visitas"}
          </summary>
          {data.ranking
            .filter((r) => r[key])
            .sort((a, b) => b[key] - a[key])
            .slice(0, 10)
            .map((r) => (
              <Link
                className="flex justify-between gap-2 py-2"
                prefetch={false}
                key={r.index}
                href={base + "/" + rows[r.index].id}
              >
                {rows[r.index].name}
                <b>{key === "amount" ? money(r.amount) : r.count}</b>
              </Link>
            ))}
        </details>
      ))}
      {[
        { label: "Servicios más frecuentes", list: data.services.slice(0, 10) },
        {
          label: "Clientes que repitieron con la misma técnica (%)",
          list: data.techs,
        },
      ].map(({ label, list }) => (
        <div key={label} className={panel}>
          <h2 className="mb-2 font-bold">{label}</h2>
          {list.length === 0
            ? "Sin registros"
            : list.map(([k, n]) => (
                <div
                  key={k}
                  className="grid grid-cols-[1fr_25%_3rem] items-center gap-2 py-1 text-sm"
                >
                  <span>{k}</span>
                  <meter
                    aria-label={k}
                    value={n}
                    max={list === data.techs ? 100 : Math.max(1, list[0][1])}
                  />
                  <b>{n}</b>
                </div>
              ))}
        </div>
      ))}
    </section>
  );
}
