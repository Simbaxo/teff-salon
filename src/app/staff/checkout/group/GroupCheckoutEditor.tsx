"use client";

import Link from "next/link";
import { useRef, useState, type ComponentProps } from "react";

import { calculateBoldProcessingFee } from "@/lib/checkout/bold-processing-fee";
import CheckoutEditor, { type CheckoutPayload } from "../[id]/CheckoutEditor";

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
};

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
        setError(
          response.status === 409
            ? "Una cita cambió durante el cobro. Revisa el estado de las citas antes de volver a intentarlo."
            : "No se pudo registrar el cobro grupal. Revisa las visitas y sus pagos.",
        );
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
          onStageVisit={(payload) => {
            setStaged((current) => [
              ...current,
              { visit: activeVisit, payload },
            ]);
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
            className="flex items-start justify-between gap-3 text-sm"
          >
            <div>
              <p className="font-medium">{visit.customerName}</p>
              <p className="text-neutral-600">{money(paymentTotal(payload))}</p>
            </div>
            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                setStaged((current) =>
                  current.filter(
                    (item) => item.visit.appointmentId !== visit.appointmentId,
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
