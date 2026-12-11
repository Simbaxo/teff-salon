"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

import {
  Pause,
  Play,
  ShieldCheck,
  LockKeyhole,
  AlertTriangle,
} from "lucide-react";

type Props = {
  status: "ACTIVE" | "PAUSED" | "DRAFT";
  version: number;
  launchBlockers: string[];
};

export default function RewardsLifecycleControls({
  status,
  version,
  launchBlockers,
}: Props) {
  const router = useRouter();

  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [completed, setCompleted] = useState(false);
  const [versionConflict, setVersionConflict] = useState(false);

  const submitting = useRef(false);

  const isPausing = status === "ACTIVE";
  const isDraft = status === "DRAFT";

  const launchBlocked = isDraft && launchBlockers.length > 0;
  const action = isDraft ? "LAUNCH" : isPausing ? "PAUSE" : "RESUME";
  const changeReason = isDraft
    ? "Lanzamiento inicial del programa."
    : reason.trim();

  const canSubmit =
    !launchBlocked &&
    confirming &&
    changeReason.length > 0 &&
    changeReason.length <= 1000 &&
    !saving &&
    !completed &&
    !versionConflict;

  function cancel() {
    if (saving) return;

    setConfirming(false);
    setReason("");
    setError("");
  }

  async function submit() {
    if (!canSubmit || submitting.current) return;

    submitting.current = true;
    setSaving(true);
    setError("");
    setSuccess("");

    try {
      const response = await fetch("/api/admin/rewards/lifecycle", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",

        headers: {
          "Content-Type": "application/json",
        },

        body: JSON.stringify({
          expectedVersion: version,
          action,
          reason: changeReason,
        }),
      });

      const result = await response.json();

      if (!response.ok || result.success !== true) {
        if (
          result.code === "VERSION_CONFLICT" ||
          result.code === "CONCURRENT_REQUEST" ||
          result.code === "INVALID_TRANSITION"
        ) {
          setVersionConflict(true);
        }

        setError(
          result.message || "No se pudo cambiar el estado del programa.",
        );

        return;
      }

      setCompleted(true);

      setSuccess(result.message || "Estado del programa actualizado.");

      setConfirming(false);
      setReason("");

      router.refresh();
    } catch {
      setError(
        "No se pudo confirmar el resultado. Recarga la página para verificar el estado del programa.",
      );

      setVersionConflict(true);
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <button
        type="button"
        disabled={
          launchBlocked || confirming || saving || completed || versionConflict
        }
        onClick={() => {
          setError("");
          setSuccess("");
          setConfirming(true);
        }}
        className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-4 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
          isPausing
            ? "border-[#D8BE83] bg-[#FAF6EC] text-[#806330]"
            : "border-[#254F3B] bg-[#254F3B] text-white"
        }`}
      >
        {launchBlocked ? (
          <LockKeyhole size={17} />
        ) : isPausing ? (
          <Pause size={17} />
        ) : (
          <Play size={17} />
        )}

        {isDraft
          ? "Lanzar TEFF Rewards"
          : isPausing
            ? "Pausar programa"
            : "Reanudar programa"}
      </button>

      {launchBlocked && (
        <ul className="list-disc space-y-1 pl-5 text-sm text-neutral-600">
          {launchBlockers.map((blocker) => (
            <li key={blocker}>{blocker}</li>
          ))}
        </ul>
      )}

      {confirming && (
        <section className="space-y-5 rounded-xl border border-neutral-200 bg-neutral-50 p-4 sm:p-5">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                isPausing
                  ? "bg-[#F3EBDD] text-[#806330]"
                  : "bg-[#E8EDE3] text-[#254F3B]"
              }`}
            >
              {isPausing ? <Pause size={23} /> : <Play size={23} />}
            </div>

            <h3 className="text-lg font-semibold text-[#254F3B]">
              {isDraft
                ? "Lanzar TEFF Rewards"
                : isPausing
                  ? "Pausar TEFF Rewards"
                  : "Reanudar TEFF Rewards"}
            </h3>
          </div>

          <p className="text-sm leading-relaxed text-neutral-600">
            {isDraft
              ? "Los clientes podrán inscribirse y acumular sellos en compras elegibles."
              : isPausing
                ? "¿Estás seguro de que deseas pausar el programa?"
                : "¿Estás seguro de que deseas reanudar el programa?"}
          </p>

          {!isDraft && (
            <>
              <div className="space-y-3 rounded-xl border border-neutral-200 bg-white p-4">
                {[
                  "Nuevas inscripciones",
                  "Acumulación de sellos",
                  "Emisión de recompensas",
                  "Notificaciones del programa",
                ].map((label) => (
                  <div
                    key={label}
                    className="flex items-center justify-between gap-3 text-sm"
                  >
                    <span className="text-neutral-600">{label}</span>

                    <span
                      className={`text-right text-xs font-semibold ${
                        isPausing ? "text-[#806330]" : "text-[#254F3B]"
                      }`}
                    >
                      {isPausing ? "Suspendidas" : "Habilitadas*"}
                    </span>
                  </div>
                ))}

                {!isPausing && (
                  <p className="text-xs leading-relaxed text-neutral-500">
                    *Sujetas a la configuración y elegibilidad de cada operación.
                  </p>
                )}
              </div>

              <div className="flex items-start gap-3 rounded-xl bg-[#E8EDE3] p-4 text-[#254F3B]">
                <ShieldCheck size={23} className="shrink-0" />

                <div>
                  <p className="text-sm font-semibold">Beneficios protegidos</p>

                  <p className="mt-2 text-xs leading-relaxed">
                    Las recompensas existentes conservan sus condiciones y fechas de
                    vencimiento. Los miembros pueden utilizar sus beneficios
                    vigentes y elegibles.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-xl bg-[#FAF6EC] p-4 text-[#806330]">
                <AlertTriangle size={20} className="shrink-0" />

                <p className="text-xs leading-relaxed">
                  Este cambio generará una nueva versión del programa. Guarda o
                  descarta cualquier modificación pendiente de configuración antes
                  de continuar.
                </p>
              </div>

              <label className="block space-y-2">
                <span className="text-sm font-medium text-neutral-700">
                  {isPausing ? "Motivo de la pausa" : "Motivo de la reanudación"} *
                </span>

                <textarea
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  disabled={saving}
                  maxLength={1000}
                  rows={3}
                  placeholder="Describe el motivo..."
                  className="w-full resize-y rounded-xl border border-neutral-300 bg-white p-3 text-sm text-neutral-900 outline-none focus:border-[#254F3B]"
                />

                <span className="block text-right text-xs text-neutral-500">
                  {reason.length}/1000
                </span>
              </label>
            </>
          )}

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
              onClick={() => void submit()}
              disabled={!canSubmit}
              className="min-h-12 rounded-xl bg-[#254F3B] px-4 text-sm font-medium text-white disabled:opacity-50"
            >
              {saving
                ? "Actualizando..."
                : isDraft
                  ? "Confirmar lanzamiento"
                  : isPausing
                    ? "Confirmar pausa"
                    : "Confirmar reanudación"}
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

          {versionConflict && (
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-3 block font-semibold underline"
            >
              Recargar configuración
            </button>
          )}
        </div>
      )}

      {success && (
        <div
          role="status"
          className="rounded-xl bg-[#E8EDE3] p-4 text-sm font-medium text-[#254F3B]"
        >
          {success}
        </div>
      )}
    </div>
  );
}
