import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { dayLabel, methods, money, summarize } from "@/lib/sales/report";
import type { Receipt } from "@/lib/sales/history";
import { btn, field, primary, Tags, Row, useData, read } from "./ui";
type Changes = { before: string[]; after: string[] };
type Data = {
  sale: Receipt;
  commissions: {
    employee: { name: string };
    commissionBase: number;
    commissionAmount: number;
    commissionRate: number;
    status: string;
  }[];
  changes: (Changes & {
    id: number;
    ownerName: string;
    reason: string;
    createdAt: string;
  })[];
  staff: { id: number; name: string }[];
};
function Diff({ data }: { data: Changes }) {
  return (
    <div className="space-y-1 text-sm">
      <p>Antes · {data.before.join(" / ")}</p>
      <p className="font-semibold text-[#1f5a43]">
        Después · {data.after.join(" / ")}
      </p>
    </div>
  );
}
function Correction({ data, saved }: { data: Data; saved: () => void }) {
  const s = data.sale;
  const [kind, choose] = useState("service"),
    [preview, set] = useState<Changes & { token: string }>(),
    [busy, lock] = useState(false),
    [error, say] = useState("");
  return (
    <details>
      <summary className="cursor-pointer py-3 font-bold text-[#1f5a43]">
        Corregir venta
      </summary>
      <form
        className="space-y-3 text-sm"
        onChange={() => {
          set(undefined);
          say("");
        }}
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          const f = new FormData(e.currentTarget);
          if (
            preview &&
            !window.confirm(
              "¿Guardar esta corrección y su motivo? No se procesará ningún pago.",
            )
          )
            return;
          lock(true);
          try {
            const result = await read<Changes & { token: string }>(
              "/api/sales/corrections",
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  saleId: s.id,
                  kind,
                  target: Number(f.get("target")),
                  value: f.get("value"),
                  reason: f.get("reason"),
                  token: preview?.token,
                }),
              },
            );
            if (preview) saved();
            else set(result);
          } catch (err) {
            set(undefined);
            say((err as Error).message);
          } finally {
            lock(false);
          }
        }}
      >
        <fieldset disabled={busy} className="space-y-3">
          <select
            className={field}
            value={kind}
            aria-label="Corrección"
            onChange={(e) => choose(e.target.value)}
          >
            <option value="service">Técnica del servicio y adicionales</option>
            <option value="tip">Destinataria de propina electrónica</option>
            {!s.group && (
              <>
                <option value="payment">Método de pago</option>
                <option value="date">Fecha de cobro</option>
              </>
            )}
          </select>
          <div key={kind} className="space-y-2">
            {kind !== "date" && (
              <select
                className={field}
                aria-label="Registro actual"
                name="target"
                required
                defaultValue=""
              >
                <option value="">Selecciona el registro</option>
                {kind === "service"
                  ? s.items
                      .filter((i) => i.itemType === "SERVICE")
                      .map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.itemName} · {i.employee?.name} · #{i.id}
                        </option>
                      ))
                  : kind === "tip"
                    ? s.tips
                        .filter(
                          (t) =>
                            t.status === "PENDING" &&
                            t.paymentMethod !== "CASH",
                        )
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.employee.name} · {money(t.amount)}
                          </option>
                        ))
                    : s.payments.map((p) => (
                        <option key={p.id} value={p.id}>
                          {methods[p.paymentMethod]} · {money(p.amount)}
                        </option>
                      ))}
              </select>
            )}
            {kind === "date" ? (
              <label>
                Fecha de cobro · conserva la fecha del servicio
                <input
                  type="date"
                  className={field}
                  name="value"
                  required
                  defaultValue={s.day}
                />
              </label>
            ) : (
              <select
                className={field}
                name="value"
                aria-label="Nuevo valor"
                required
                defaultValue=""
              >
                <option value="">Selecciona el nuevo valor</option>
                {kind === "payment"
                  ? Object.entries(methods).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))
                  : data.staff.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
              </select>
            )}
          </div>
          <textarea
            className={field + " py-2"}
            name="reason"
            required
            minLength={5}
            maxLength={500}
            placeholder="Motivo obligatorio"
            aria-label="Motivo"
          />
          {preview && (
            <>
              <Diff data={preview} />
              <p>
                Se actualizará el registro interno. No se cobra ni devuelve
                dinero.
              </p>
            </>
          )}
          {error && (
            <p role="alert" className="text-red-700">
              {error}
            </p>
          )}
          <button className={primary}>
            {preview ? "Confirmar corrección" : "Ver cambios"}
          </button>
        </fieldset>
      </form>
    </details>
  );
}
export function Detail({
  id,
  owner,
  close,
  saved,
}: {
  id: number;
  owner: boolean;
  close: () => void;
  saved: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    [revision, reload] = useState(0);
  useEffect(() => {
    const node = ref.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const { data, error } = useData<Data>(
    "/api/sales/history?saleId=" + id,
    revision,
  );
  const s = data?.sale,
    totals = s && summarize([s]);
  return (
    <dialog
      ref={ref}
      aria-label={"Venta " + id}
      onCancel={close}
      className="m-auto max-h-[90dvh] w-[94vw] max-w-xl rounded-2xl bg-white text-neutral-900 backdrop:bg-black/50"
    >
      <header className="sticky top-0 flex items-center justify-between bg-[#1f5a43] px-4 py-3 text-white">
        <b>Venta #{id}</b>
        <button className={btn} onClick={close}>
          Cerrar ×
        </button>
      </header>
      <div className="space-y-4 p-5">
        {revision > 0 && <p role="status">Corrección guardada.</p>}
        {error ||
          (!data || !s || !totals ? (
            "Cargando…"
          ) : (
            <>
              <p className="text-sm">
                Cobro · {dayLabel(s.day)} · {s.time}
                <br />
                Servicio · {s.serviceDays.map(dayLabel).join(", ")}{" "}
                {s.bookings.map((b) => " · Reserva #" + b)}
              </p>
              {s.customers.map((c) => (
                <Link
                  className="block font-bold text-[#1f5a43] underline"
                  key={c.id}
                  href={"/staff/customers/" + c.id}
                >
                  {c.name} · {c.phone} ↗
                </Link>
              ))}
              <Tags s={s} />
              <section>
                <b>Servicios y adicionales</b>
                {s.items.map((i) => (
                  <Row
                    key={i.id}
                    label={
                      (i.itemType === "SERVICE" ? "" : "+ ") +
                      i.itemName +
                      " · " +
                      (i.employee?.name || "Sin desglose")
                    }
                    value={i.unitPrice}
                  />
                ))}
                <Row label="Subtotal" value={s.subtotal} />
                <Row label="Descuentos" value={-s.discountTotal} />
                <Row label={<b>Venta neta</b>} value={s.finalTotal} />
              </section>
              <section>
                <b>Pagos y propinas</b>
                {s.payments.map((p) => (
                  <Row
                    key={p.id}
                    label={methods[p.paymentMethod] || p.paymentMethod}
                    value={p.amount}
                  />
                ))}
                <Row label="Recargo Bold" value={totals.fees} />
                <Row label="Total cobrado" value={totals.paid + totals.fees} />
                {s.tips.map((t) => (
                  <Row
                    key={t.id}
                    label={
                      "Propina · " +
                      t.employee.name +
                      " · " +
                      methods[t.paymentMethod] +
                      (t.paymentMethod === "CASH" ? " directa" : " incluida")
                    }
                    value={t.amount}
                  />
                ))}
              </section>
              {owner && (
                <>
                  <section>
                    <b>Comisiones</b>
                    {data.commissions.map((c, i) => (
                      <Row
                        key={i}
                        label={
                          c.employee.name +
                          " · " +
                          c.commissionRate +
                          "% de " +
                          money(c.commissionBase) +
                          (c.status === "PAID" ? " · Pagada" : " · Pendiente")
                        }
                        value={c.commissionAmount}
                      />
                    ))}
                  </section>
                  <Correction
                    data={data}
                    saved={() => {
                      reload((n) => n + 1);
                      saved();
                      ref.current?.scrollTo(0, 0);
                    }}
                  />
                  {data.changes.map((c) => (
                    <section
                      className="border-t pt-2 text-sm break-words"
                      key={c.id}
                    >
                      <b>
                        {c.ownerName} ·{" "}
                        {new Date(c.createdAt).toLocaleString("es-CO", {
                          timeZone: "America/Bogota",
                        })}
                      </b>
                      <p>{c.reason}</p>
                      <Diff data={c} />
                    </section>
                  ))}
                </>
              )}
            </>
          ))}
      </div>
    </dialog>
  );
}
