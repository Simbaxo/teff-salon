"use client";

import Link from "next/link";
import { useRef, useState, type ComponentProps } from "react";

import { calculateBoldProcessingFee } from "@/lib/checkout/bold-processing-fee";
import CheckoutEditor, {
  type CheckoutDraft,
  type CheckoutPayload,
} from "../[id]/CheckoutEditor";

export type GroupCheckoutVisit = Pick<
  ComponentProps<typeof CheckoutEditor>,
  | "appointmentId"
  | "visitAppointments"
  | "attributedCheckoutEnabled"
  | "loyaltyCheckoutEnabled"
  | "qualifiedTechnicians"
> & {
  customerId: number;
  customerName: string;
  timeLabel: string;
};

type StagedVisit = {
  visit: GroupCheckoutVisit;
  payload: CheckoutPayload;
  draft: CheckoutDraft;
};

function groupError(status: number, detail: unknown, staged: StagedVisit[]) {
  const data =
    detail && typeof detail === "object"
      ? (detail as Record<string, unknown>)
      : {};
  const item = staged.find(
    ({ visit }) => visit.appointmentId === data.appointmentId,
  );
  const service = item?.draft.services.find(
    (row) => row.service.id === data.serviceId,
  );
  const messages = new Map<string, string>([
    [
      "Payment total does not match amount due",
      "Revisa los pagos. Deben cubrir el total y las propinas electrónicas.",
    ],
    ["Invalid payment information", "Revisa los métodos de pago y sus montos."],
    [
      "Invalid tip information",
      "Revisa los montos y los métodos de las propinas.",
    ],
    [
      "Tip recipient did not work on this customer visit",
      "Revisa a qué técnica asignaste la propina.",
    ],
    [
      "Customer visit has already been completed",
      "Esta visita ya fue cobrada. Verifica la venta antes de continuar.",
    ],
    [
      "One or more add-ons are not valid for the selected services",
      "Revisa los adicionales de los servicios seleccionados.",
    ],
    [
      "All services in this customer visit must be ready before checkout",
      "Hay servicios que aún no están listos para cobrar.",
    ],
    [
      "An inactive service cannot be added during checkout",
      "Quita el servicio inactivo antes de cobrar.",
    ],
    ["Discount exceeds subtotal", "El descuento supera el subtotal."],
  ]);
  const fallback =
    status === 409
      ? "La cita o la venta cambió. Verifica su estado antes de volver a intentarlo."
      : status === 401
        ? "Inicia sesión para continuar."
        : status === 403
          ? "No tienes permiso para registrar este cobro."
          : status === 404
            ? "Una cita ya no está disponible."
            : status >= 500
              ? "No se pudo confirmar el cobro. Verifica las ventas antes de volver a intentarlo."
              : "Revisa los servicios, las técnicas y los pagos de la visita.";
  const error = typeof data.error === "string" ? data.error : "";
  const reason =
    messages.get(error) ??
    (status < 500 &&
    (typeof data.conflictType === "string" ||
      error.startsWith("El pago por ")) &&
    error
      ? error
      : fallback);
  return [item?.visit.customerName, service?.service.nameEs, reason]
    .filter(Boolean)
    .join(" · ");
}

function money(amount: number) {
  return `$${amount.toLocaleString("es-CO")} COP`;
}

function paymentTotal(
  payload: CheckoutPayload,
  method?: CheckoutPayload["payments"][number]["paymentMethod"],
) {
  return payload.payments.reduce(
    (total, payment) =>
      total +
      (!method || payment.paymentMethod === method ? payment.amount : 0),
    0,
  );
}

export default function GroupCheckoutEditor({
  visits,
}: {
  visits: GroupCheckoutVisit[];
}) {
  const [activeVisit, setActiveVisit] = useState<GroupCheckoutVisit | null>(
    null,
  );
  const [staged, setStaged] = useState<StagedVisit[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [error, setError] = useState("");
  const submissionInProgress = useRef(false);

  const stagedCustomerIds = new Set(
    staged.map(({ visit }) => visit.customerId),
  );
  const availableVisits = visits.filter(
    (visit) => !stagedCustomerIds.has(visit.customerId),
  );

  const cash = staged.reduce(
    (total, { payload }) => total + paymentTotal(payload, "CASH"),
    0,
  );
  const transfer = staged.reduce(
    (total, { payload }) => total + paymentTotal(payload, "TRANSFER"),
    0,
  );
  const bold = staged.reduce(
    (total, { payload }) => total + paymentTotal(payload, "BOLD"),
    0,
  );
  const boldFee = calculateBoldProcessingFee(bold);
  const total = cash + transfer + bold + boldFee;

  async function completeGroup() {
    if (submissionInProgress.current || completed || staged.length < 2) return;

    submissionInProgress.current = true;
    setSubmitting(true);
    setError("");

    try {
      const response = await fetch("/api/checkout/group", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ visits: staged.map(({ payload }) => payload) }),
      });

      if (!response.ok) {
        const detail: unknown = await response.json().catch(() => null);
        setError(groupError(response.status, detail, staged));
        return;
      }

      setCompleted(true);
    } catch {
      setError(
        "Se perdió la conexión. Verifica el estado de las ventas antes de volver a intentar.",
      );
    } finally {
      submissionInProgress.current = false;
      setSubmitting(false);
    }
  }

  if (completed) {
    return (
      <section className="mt-6 space-y-3 rounded-2xl bg-white p-5 shadow-sm">
        <h2 className="text-xl font-bold">Cobro grupal registrado</h2>
        <p>
          {staged.length} ventas registradas · {money(total)}
        </p>
        <Link href="/staff" className="font-semibold text-[#1F5A43]">
          Volver a las citas
        </Link>
      </section>
    );
  }

  if (activeVisit) {
    return (
      <section className="mt-6">
        <h2 className="text-xl font-bold">{activeVisit.customerName}</h2>
        <CheckoutEditor
          key={activeVisit.appointmentId}
          appointmentId={activeVisit.appointmentId}
          visitAppointments={activeVisit.visitAppointments}
          attributedCheckoutEnabled={activeVisit.attributedCheckoutEnabled}
          loyaltyCheckoutEnabled={activeVisit.loyaltyCheckoutEnabled}
          qualifiedTechnicians={activeVisit.qualifiedTechnicians}
          initialDraft={
            staged.find(
              (item) => item.visit.customerId === activeVisit.customerId,
            )?.draft
          }
          onStageVisit={(payload, draft) => {
            setStaged((current) => {
              const next = { visit: activeVisit, payload, draft };
              const index = current.findIndex(
                (item) => item.visit.customerId === activeVisit.customerId,
              );
              return index < 0
                ? [...current, next]
                : current.map((item, i) => (i === index ? next : item));
            });
            setActiveVisit(null);
            setError("");
          }}
          onExitGroupVisit={() => setActiveVisit(null)}
        />
      </section>
    );
  }

  return (
    <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <section className="space-y-3 rounded-2xl bg-white p-5 shadow-sm">
        <h2 className="text-lg font-bold">Visitas disponibles</h2>
        {availableVisits.length === 0 && (
          <p className="text-sm text-neutral-600">
            No hay más visitas listas para agregar.
          </p>
        )}
        {availableVisits.map((visit) => (
          <button
            key={visit.appointmentId}
            type="button"
            disabled={submitting}
            onClick={() => setActiveVisit(visit)}
            className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border border-neutral-200 px-4 text-left hover:bg-neutral-50 disabled:opacity-50"
          >
            <span className="font-semibold">{visit.customerName}</span>
            <span className="text-sm text-neutral-600">{visit.timeLabel}</span>
          </button>
        ))}
      </section>

      <section className="space-y-4 self-start rounded-2xl bg-white p-5 shadow-sm">
        <h2 className="text-lg font-bold">Resumen del grupo</h2>
        {staged.length < 2 && (
          <p className="text-sm text-neutral-600">
            Agrega al menos dos clientes.
          </p>
        )}
        {staged.map(({ visit, payload }) => (
          <div
            key={visit.appointmentId}
            className="flex flex-wrap items-center justify-between gap-2 text-sm"
          >
            <div>
              <p className="font-medium">{visit.customerName}</p>
              <p className="text-neutral-600">{money(paymentTotal(payload))}</p>
            </div>
            <div className="ml-auto flex items-center gap-1">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setActiveVisit(visit)}
                className="min-h-11 rounded-lg bg-emerald-50 px-3 font-semibold text-[#1F5A43] disabled:opacity-50"
                aria-label={`Editar visita de ${visit.customerName}`}
              >
                Editar
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setStaged((current) =>
                    current.filter(
                      (item) =>
                        item.visit.appointmentId !== visit.appointmentId,
                    ),
                  );
                  setError("");
                }}
                className="min-h-10 px-2 font-semibold text-[#1F5A43] disabled:opacity-50"
                aria-label={`Quitar a ${visit.customerName}`}
              >
                Quitar
              </button>
            </div>
          </div>
        ))}

        {staged.length > 0 && (
          <dl className="space-y-2 border-t border-neutral-200 pt-4 text-sm">
            {cash > 0 && (
              <div className="flex justify-between gap-3">
                <dt>Efectivo</dt>
                <dd>{money(cash)}</dd>
              </div>
            )}
            {transfer > 0 && (
              <div className="flex justify-between gap-3">
                <dt>Transferencia</dt>
                <dd>{money(transfer)}</dd>
              </div>
            )}
            {bold > 0 && (
              <>
                <div className="flex justify-between gap-3">
                  <dt>Recargo Bold incluido</dt>
                  <dd>{money(boldFee)}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt>Total en datáfono</dt>
                  <dd>{money(bold + boldFee)}</dd>
                </div>
              </>
            )}
            <div className="flex justify-between gap-3 pt-2 font-bold">
              <dt>Total a cobrar</dt>
              <dd>{money(total)}</dd>
            </div>
          </dl>
        )}

        {error && (
          <p role="alert" className="text-sm font-semibold text-red-700">
            {error}
          </p>
        )}
        <button
          type="button"
          disabled={submitting || staged.length < 2}
          onClick={completeGroup}
          className="min-h-12 w-full rounded-xl bg-[#1F5A43] px-4 font-semibold text-white disabled:opacity-40"
        >
          {submitting ? "Registrando cobro..." : "Registrar cobro grupal"}
        </button>
      </section>
    </div>
  );
}
