"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

import {
  ShieldCheck,
  AlertTriangle,
  LockKeyhole,
  CheckCircle,
} from "lucide-react";

type Props = {
  programVersion: number;
  launchDate: string;
  previewHash: string;
  approvalAvailable: boolean;
  replacementImportId?: number;

  summary: {
    salesEvaluated: number;
    eligibleCustomers: number;
    qualifyingCredits: number;
    skippedSales: number;
    requiresReview: number;
    potentialRewards: number;
    maximumDiscountExposure: number;
  };
};

export default function HistoricalApprovalControls({
  programVersion,
  launchDate,
  previewHash,
  approvalAvailable,
  replacementImportId,
  summary,
}: Props) {
  const router = useRouter();

  const [confirming, setConfirming] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [completed, setCompleted] = useState(false);
  const [requiresRefresh, setRequiresRefresh] = useState(false);

  const submitting = useRef(false);

  const canApprove =
    approvalAvailable &&
    confirming &&
    confirmed &&
    reason.trim().length > 0 &&
    reason.trim().length <= 1000 &&
    !saving &&
    !completed &&
    !requiresRefresh;

  function cancel() {
    if (saving) return;

    setConfirming(false);
    setConfirmed(false);
    setReason("");
    setError("");
  }

  async function approve() {
    if (!canApprove || submitting.current) return;

    submitting.current = true;

    setSaving(true);
    setError("");
    setSuccess("");

    try {
      const response = await fetch("/api/admin/rewards/history/approve", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",

        headers: {
          "Content-Type": "application/json",
        },

        body: JSON.stringify({
          expectedVersion: programVersion,
          launchDate,
          previewHash,
          reason: reason.trim(),
          confirmed: true,
          ...(replacementImportId !== undefined ? { replacementImportId } : {}),
        }),
      });

      const result = await response.json();

      if (!response.ok || result.success !== true) {
        if (response.status === 409) {
          setRequiresRefresh(true);
        }

        setError(result.message || "No se pudo aprobar la importación.");

        return;
      }

      setCompleted(true);
      setConfirming(false);

      setSuccess(
        result.message || "Importación histórica aprobada correctamente.",
      );
    } catch {
      setRequiresRefresh(true);

      setError(
        "No se pudo confirmar el resultado. Actualiza la página antes de realizar otra solicitud.",
      );
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  const metrics = [
    {
      label: "Ventas evaluadas",
      value: summary.salesEvaluated,
    },
    {
      label: "Clientes elegibles",
      value: summary.eligibleCustomers,
    },
    {
      label: "Créditos históricos",
      value: summary.qualifyingCredits,
    },
    {
      label: "Recompensas potenciales",
      value: summary.potentialRewards,
    },
    {
      label: "Ventas excluidas",
      value: summary.skippedSales,
    },
    {
      label: "Exposición financiera inicial",
      value: `$${summary.maximumDiscountExposure.toLocaleString("es-CO")} COP`,
    },
  ];

  return (
    <div className="space-y-4">
      {!confirming && !completed && (
        <button
          type="button"
          disabled={!approvalAvailable || saving || requiresRefresh}
          onClick={() => {
            setError("");
            setConfirming(true);
          }}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#254F3B] px-4 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          {approvalAvailable ? (
            <ShieldCheck size={19} />
          ) : (
            <LockKeyhole size={19} />
          )}
          Revisar y aprobar importación
        </button>
      )}

      {!approvalAvailable && (
        <p className="text-xs leading-relaxed text-neutral-500">
          La aprobación solo está disponible en el entorno local autorizado y en
          la fecha prevista de lanzamiento.
        </p>
      )}

      {confirming && (
        <section className="space-y-5 rounded-xl border border-neutral-200 bg-neutral-50 p-4 sm:p-5">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#E8EDE3] text-[#254F3B]">
              <ShieldCheck size={24} />
            </div>

            <h3 className="text-lg font-semibold text-[#254F3B]">
              {replacementImportId !== undefined
                ? "Confirmar reemplazo de importación"
                : "Confirmar importación histórica"}
            </h3>
          </div>

          <p className="text-xs text-neutral-500">
            Versión revisada: {programVersion}
            {" · "}
            Lanzamiento: {launchDate}
          </p>

          <div className="divide-y divide-neutral-100 rounded-xl border border-neutral-200 bg-white px-4">
            {metrics.map((metric) => (
              <div
                key={metric.label}
                className="flex items-center justify-between gap-4 py-3 text-sm"
              >
                <span className="text-neutral-600">{metric.label}</span>

                <span className="shrink-0 text-right font-semibold text-[#254F3B]">
                  {metric.value}
                </span>
              </div>
            ))}
          </div>

          {replacementImportId !== undefined && (
            <div className="flex items-start gap-3 rounded-xl border border-[#E8D3A0] bg-[#FAF6EC] p-4 text-[#806330]">
              <AlertTriangle size={22} className="shrink-0" />

              <div>
                <p className="text-sm font-semibold">
                  Reemplazo de importación #{replacementImportId}
                </p>

                <p className="mt-2 text-xs leading-relaxed">
                  La importación anterior y sus créditos serán reemplazados
                  únicamente cuando esta aprobación se complete correctamente.
                  El historial original se conservará.
                </p>
              </div>
            </div>
          )}

          {summary.requiresReview > 0 && (
            <div className="flex items-start gap-3 rounded-xl bg-[#FAF6EC] p-4 text-[#806330]">
              <AlertTriangle size={22} className="shrink-0" />

              <div>
                <p className="text-sm font-semibold">
                  {summary.requiresReview}
                  {summary.requiresReview === 1
                    ? " venta requiere revisión"
                    : " ventas requieren revisión"}
                </p>

                <p className="mt-2 text-xs leading-relaxed">
                  Las ventas excluidas no recibirán créditos históricos.
                </p>
              </div>
            </div>
          )}

          <div className="rounded-xl bg-[#E8EDE3] p-4 text-[#254F3B]">
            <p className="text-sm font-semibold">
              Beneficios pendientes de inscripción
            </p>

            <p className="mt-2 text-xs leading-relaxed">
              Los créditos quedarán pendientes de aplicación. Su utilización
              estará sujeta a la inscripción verificada dentro del plazo de 90
              días y a la revalidación de elegibilidad.
            </p>

            <p className="mt-3 text-xs leading-relaxed">
              Esta aprobación no crea membresías, no emite recompensas y no
              modifica registros financieros anteriores.
            </p>
          </div>

          <label className="block space-y-2">
            <span className="text-sm font-medium text-neutral-700">
              Motivo de aprobación *
            </span>

            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={1000}
              rows={3}
              disabled={saving}
              placeholder="Describe el motivo de la aprobación..."
              className="w-full resize-y rounded-xl border border-neutral-300 bg-white p-3 text-sm text-neutral-900 outline-none focus:border-[#254F3B]"
            />

            <span className="block text-right text-xs text-neutral-500">
              {reason.length}/1000
            </span>
          </label>

          <label className="flex items-start gap-3 rounded-xl border border-neutral-200 bg-white p-4">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={saving}
              onChange={(event) => setConfirmed(event.target.checked)}
              className="mt-1 h-5 w-5 shrink-0 accent-[#254F3B]"
            />

            <span className="text-sm leading-relaxed text-neutral-700">
              Confirmo que he revisado los resultados y autorizo la importación
              de los créditos elegibles.
            </span>
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={cancel}
              disabled={saving}
              className="min-h-12 rounded-xl border border-neutral-200 bg-white px-4 text-sm font-medium text-[#254F3B] disabled:opacity-50"
            >
              Cancelar
            </button>

            <button
              type="button"
              onClick={() => void approve()}
              disabled={!canApprove}
              className="min-h-12 rounded-xl bg-[#254F3B] px-4 text-sm font-medium text-white disabled:opacity-50"
            >
              {saving
                ? "Aprobando..."
                : replacementImportId !== undefined
                  ? "Confirmar reemplazo"
                  : "Aprobar importación"}
            </button>
          </div>
        </section>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          {error}

          {requiresRefresh && (
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-3 block font-semibold underline"
            >
              Actualizar vista previa
            </button>
          )}
        </div>
      )}

      {success && (
        <div
          role="status"
          className="space-y-3 rounded-xl bg-[#E8EDE3] p-4 text-[#254F3B]"
        >
          <div className="flex items-center gap-2">
            <CheckCircle size={22} />

            <p className="text-sm font-semibold">{success}</p>
          </div>

          <p className="text-xs leading-relaxed">
            Los créditos históricos han quedado registrados como pendientes.
          </p>

          <button
            type="button"
            onClick={() => router.replace("/admin/rewards/history")}
            className="min-h-11 rounded-xl bg-[#254F3B] px-4 text-sm font-medium text-white"
          >
            Continuar
          </button>
        </div>
      )}
    </div>
  );
}
