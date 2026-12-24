"use client";
import { useState, useEffect } from "react";
import { ArrowDownLeft, ArrowUpRight, History } from "lucide-react";
import { ledgerLabels } from "@/lib/cashbox/ledger";
import { CajaDialog } from "./CajaDialog";

type Movement = {
  id: number;
  createdAt: string;
  type: keyof typeof ledgerLabels;
  source?: "movement" | "sale";
  saleId?: number;
  amount: number;
  description: string | null;
  recordedBy: { name: string } | null;
  employee: { name: string } | null;
  reversalOfId: number | null;
  reversedBy: { id: number; createdAt: string } | null;
};
type Count = {
  id: number;
  createdAt: string;
  countedAmount: number;
  expectedAmount: number;
  difference: number;
  notes: string | null;
  countedBy: { name: string };
};
type Result = {
  movements?: Movement[];
  counts?: Count[];
  nextCursor: number | string | null;
};
const money = (n: number) => "$" + n.toLocaleString("es-CO");
const date = (s: string) =>
  new Date(s).toLocaleString("es-CO", {
    timeZone: "America/Bogota",
    dateStyle: "medium",
    timeStyle: "short",
  });
function useRows(url: string) {
  const [result, setResult] = useState<{
    url: string;
    data?: Result;
    error?: boolean;
  }>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch(url, { signal: controller.signal, cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw Error();
        const data = await res.json();
        if (!controller.signal.aborted) setResult({ url, data });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ url, error: true });
      });
    return () => controller.abort();
  }, [url, retry]);
  const current = result?.url === url ? result : undefined;
  return {
    data: current?.data,
    status: current?.error ? (
      <button
        type="button"
        className="py-3 text-sm font-semibold text-red-700"
        onClick={() => {
          setResult(undefined);
          setRetry((v) => v + 1);
        }}
      >
        No se pudo cargar. Reintentar
      </button>
    ) : !current ? (
      <p role="status" className="py-3 text-sm">
        Consultando…
      </p>
    ) : null,
  };
}
function CountRow({
  item,
  compact = false,
}: {
  item: Count;
  compact?: boolean;
}) {
  const d = item.difference;
  return (
    <div className="py-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>{compact ? "Último conteo" : "Conteo #" + item.id}</strong>
        <span
          className={
            "rounded-lg px-2 py-1 text-xs font-bold " +
            (d === 0
              ? "bg-emerald-50 text-emerald-800"
              : "bg-amber-100 text-amber-900")
          }
        >
          {d === 0
            ? "Cuadrado"
            : (d > 0 ? "Sobrante " : "Faltante ") + money(Math.abs(d))}
        </span>
      </div>
      <p className="my-1 text-xs text-neutral-600">
        {date(item.createdAt)} · {item.countedBy.name}
      </p>
      <p className="flex flex-wrap gap-x-4">
        <span>Esperado {money(item.expectedAmount)}</span>
        <span>Contado {money(item.countedAmount)}</span>
      </p>
      {!compact && item.notes && (
        <p className="mt-2 break-words text-neutral-600">{item.notes}</p>
      )}
    </div>
  );
}
export function LastCount() {
  const { data, status } = useRows("/api/cashbox/counts?limit=1");
  return (
    <section className="rounded-2xl border border-neutral-200 bg-white px-4 shadow-sm">
      {status ??
        (data?.counts?.[0] ? (
          <CountRow item={data.counts[0]} compact />
        ) : (
          <p className="py-3 text-sm">Sin conteos registrados</p>
        ))}
    </section>
  );
}
function MovementRow({
  item,
  compact = false,
}: {
  item: Movement;
  compact?: boolean;
}) {
  const incoming = item.amount > 0,
    Icon = incoming ? ArrowDownLeft : ArrowUpRight;
  const color = incoming ? "text-emerald-800" : "text-rose-700";
  return (
    <div className="flex gap-2 py-3 text-sm">
      <div
        className={
          "grid size-8 shrink-0 place-items-center rounded-full " +
          color +
          (incoming ? " bg-emerald-50" : " bg-rose-50")
        }
      >
        <Icon size={18} />
      </div>
      <div className="min-w-0 flex-1 break-words">
        <div className="flex flex-wrap justify-between gap-x-2">
          <strong>{ledgerLabels[item.type]}{item.source === "sale" && ` #${item.saleId}`}</strong>
          <strong className={color}>
            {incoming ? "+" : "−"}
            {money(Math.abs(item.amount))}
          </strong>
        </div>
        <p className="text-xs text-neutral-600">
          {!compact && item.source !== "sale" && "#" + item.id + " · "}
          {date(item.createdAt)}{item.recordedBy && ` · ${item.recordedBy.name}`}
        </p>
        <p
          className={compact && item.source !== "sale" ? "truncate text-neutral-600" : "text-neutral-600"}
        >
          {[item.employee?.name, item.description].filter(Boolean).join(" · ")}
        </p>
        {item.reversalOfId && <p>Reversión de #{item.reversalOfId}</p>}
        {item.reversedBy && (
          <p>
            Revertido por #{item.reversedBy.id} ·{" "}
            {date(item.reversedBy.createdAt)}
          </p>
        )}
      </div>
    </div>
  );
}
const field =
  "min-w-0 w-full rounded-xl border border-neutral-300 bg-white p-2.5 text-base";
function Pages({ counts }: { counts: boolean }) {
  const [filters, setFilters] = useState(""),
    [pages, setPages] = useState<(number | string)[]>([]),
    [error, setError] = useState("");
  const { data, status } = useRows(
    "/api/cashbox/" +
      (counts ? "counts" : "movements") +
      "?limit=10&cursor=" +
      encodeURIComponent(String(pages.at(-1) ?? 0)) +
      (counts ? "&" : "&ledger=1&") +
      filters,
  );
  return (
    <>
      <form
        className="my-4 grid grid-cols-2 gap-2 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          const params = new URLSearchParams();
          new FormData(e.currentTarget).forEach((v, k) =>
            params.set(k, String(v)),
          );
          if (
            params.get("to") &&
            String(params.get("from")) > String(params.get("to"))
          ) {
            setError("Desde debe ser anterior o igual a Hasta.");
            return;
          }
          setError("");
          setPages([]);
          setFilters(params.toString());
        }}
        onReset={() => {
          setError("");
          setPages([]);
          setFilters("");
        }}
      >
        <input
          name="q"
          aria-label="Buscar"
          maxLength={100}
          placeholder={
            counts ? "Nota o responsable" : "Venta #, cliente, técnica o descripción"
          }
          className={field + " col-span-2"}
        />
        {!counts && (
          <select
            name="type"
            aria-label="Tipo de movimiento"
            className={field + " col-span-2"}
          >
            <option value="">Todos los movimientos</option>
            {Object.entries(ledgerLabels).map(([value, label]) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </select>
        )}
        <label className="min-w-0">
          Desde
          <input className={field} name="from" type="date" />
        </label>
        <label className="min-w-0">
          Hasta
          <input className={field} name="to" type="date" />
        </label>
        <button className="min-h-11 rounded-xl bg-[#1F5A43] font-semibold text-white">
          Buscar
        </button>
        <button type="reset" className="rounded-xl border border-neutral-200">
          Limpiar
        </button>
        {error && (
          <p role="alert" className="col-span-2 text-red-700">
            {error}
          </p>
        )}
      </form>
      <div className="flex items-center justify-between text-sm font-semibold text-[#1F5A43]">
        <button
          className="min-h-11 disabled:opacity-40"
          disabled={!pages.length}
          onClick={() => setPages(pages.slice(0, -1))}
        >
          ← Anterior
        </button>
        Página {pages.length + 1}
        <button
          className="min-h-11 disabled:opacity-40"
          disabled={!data?.nextCursor}
          onClick={() => {
            if (data?.nextCursor) setPages([...pages, data.nextCursor]);
          }}
        >
          Siguiente →
        </button>
      </div>
      <div className="divide-y divide-neutral-100">
        {status}
        {data?.counts?.map((c) => (
          <CountRow key={c.id} item={c} />
        ))}
        {data?.movements?.map((m) => (
          <MovementRow key={`${m.source ?? "movement"}-${m.id}`} item={m} />
        ))}
        {data && !data.counts?.length && !data.movements?.length && (
          <p className="py-4">Sin resultados.</p>
        )}
      </div>
    </>
  );
}
export default function CajaHistory() {
  const { data, status } = useRows("/api/cashbox/movements?limit=5&ledger=1");
  const [counts, setCounts] = useState(false);
  return (
    <section className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
      <h2 className="font-bold">Movimientos recientes</h2>
      <div className="divide-y divide-neutral-100">
        {status}
        {data?.movements?.map((m) => (
          <MovementRow key={`${m.source ?? "movement"}-${m.id}`} item={m} compact />
        ))}
        {data && !data.movements?.length && (
          <p className="py-3 text-sm">Sin movimientos registrados.</p>
        )}
      </div>
      <CajaDialog wide label="Ver historial completo" icon={History}>
        <div className="p-4">
          <div className="flex gap-2">
            {["Movimientos", "Conteos físicos"].map((label, i) => (
              <button
                aria-pressed={counts === Boolean(i)}
                key={label}
                onClick={() => setCounts(Boolean(i))}
                className="min-h-11 flex-1 rounded-xl bg-neutral-100 text-sm font-bold aria-pressed:bg-[#1F5A43] aria-pressed:text-white"
              >
                {label}
              </button>
            ))}
          </div>
          <Pages key={String(counts)} counts={counts} />
        </div>
      </CajaDialog>
    </section>
  );
}
