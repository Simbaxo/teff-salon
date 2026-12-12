"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Props = {
  version: number;
  birthdayPaused: boolean;
  referralPaused: boolean;
};

type Campaign = "BIRTHDAY" | "REFERRAL";

export default function RewardsCampaignControls({
  version,
  birthdayPaused,
  referralPaused,
}: Props) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function updateCampaign(campaign: Campaign, paused: boolean) {
    if (saving) return;

    const action = paused ? "pausar" : "reanudar";
    const label = campaign === "BIRTHDAY" ? "cumpleaños" : "referidos";
    if (!window.confirm(`¿Quieres ${action} la campaña de ${label}?`)) return;

    setSaving(true);
    setError("");

    try {
      const response = await fetch("/api/admin/rewards/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ campaign, paused, expectedVersion: version }),
      });

      const result = await response.json();

      if (!response.ok || result.success !== true) {
        setError(
          result.code === "VERSION_CONFLICT"
            ? "La configuración cambió. Recarga la página e inténtalo de nuevo."
            : "No se pudo actualizar la campaña.",
        );
        setSaving(false);
        return;
      }

      // A new settings version refreshes this panel and the other Owner forms.
      router.refresh();
      if (!result.changed) setSaving(false);
    } catch {
      setError(
        "No se pudo confirmar el cambio. Recarga la página para verificarlo.",
      );
      setSaving(false);
    }
  }

  const campaigns = [
    {
      id: "BIRTHDAY",
      label: "Cumpleaños",
      paused: birthdayPaused,
      description: "La pausa detiene la emisión de nuevas recompensas.",
    },
    {
      id: "REFERRAL",
      label: "Referidos",
      paused: referralPaused,
      description: "La pausa detiene el registro de nuevos referidos.",
    },
  ] as const;

  return (
    <section className="rounded-2xl border border-neutral-200 bg-white p-5">
      <h2 className="text-lg font-semibold text-[#254F3B]">Campañas</h2>
      <p className="mt-2 text-sm text-neutral-600">
        Las recompensas emitidas conservan su vigencia. Los referidos ya
        registrados pueden seguir calificando.
      </p>

      <div className="mt-4 divide-y divide-neutral-200">
        {campaigns.map(({ id, label, paused, description }) => (
          <div
            key={id}
            className="flex flex-wrap items-center justify-between gap-3 py-3"
          >
            <div>
              <h3 className="font-medium">{label}</h3>
              <p className="text-sm text-neutral-600">{description}</p>
              <p className="mt-1 text-xs font-semibold text-[#254F3B]">
                {paused ? "Pausada" : "Habilitada"}
              </p>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={() => void updateCampaign(id, !paused)}
              className="min-h-10 rounded-lg border border-[#254F3B] px-4 text-sm font-medium text-[#254F3B] disabled:opacity-50"
            >
              {paused ? "Reanudar" : "Pausar"}
            </button>
          </div>
        ))}
      </div>

      {saving && (
        <p role="status" className="text-sm">
          Actualizando campaña…
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </section>
  );
}
