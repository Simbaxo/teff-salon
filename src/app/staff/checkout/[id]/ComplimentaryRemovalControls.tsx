"use client";

import {
  removalEligible, removalKind,
  type PaidService, type RemovalClaim, type RemovalLine, type RemovalOrigin,
} from "@/lib/checkout/removal-policy";

export type RemovalDraftClaim = RemovalClaim & { originalPrice: number };

type Props = {
  lines: RemovalLine[];
  services: PaidService[];
  claims: RemovalDraftClaim[];
  verifiedMember: boolean;
  disabled: boolean;
  onChange: (line: RemovalLine, claim: RemovalClaim | null) => void;
};

export default function ComplimentaryRemovalControls({
  lines, services, claims, verifiedMember, disabled, onChange,
}: Props) {
  const removals = lines.filter((line) => removalKind(line));
  if (!removals.length) return null;
  return (
    <section className="mt-4 space-y-3 rounded-xl border border-neutral-200 bg-white p-4">
      <h3 className="font-semibold text-black">Retiros y cortesías</h3>
      <p className="text-sm text-neutral-600">
        Verifica la procedencia del retiro. Las cortesías externas requieren una membresía TEFF Rewards activa y un servicio elegible.
      </p>
      {removals.map((line) => {
        const active = claims.find((c) => c.lineKey === line.key && line.price === 0);
        const choices = services.flatMap((parent) =>
          (["TEFF", "EXTERNAL"] as RemovalOrigin[])
            .filter((origin) => removalEligible(line, parent, origin, verifiedMember))
            .filter(() => !claims.some((c) => c.lineKey !== line.key &&
              c.parentServiceId === parent.id && lines.some((l) => l.key === c.lineKey && l.price === 0)))
            .map((origin) => ({ parent, origin })),
        );
        return (
          <div key={line.key} className="rounded-lg bg-neutral-50 p-3">
            <label className="block text-sm font-semibold" htmlFor={"removal-" + line.key}>
              {line.nameEs} · {line.price === 0 ? "Sin costo" : "$" + line.price.toLocaleString("es-CO")}
            </label>
            <select
              id={"removal-" + line.key}
              value={active ? active.origin + ":" + active.parentServiceId : ""}
              disabled={disabled}
              onChange={(event) => {
                const choice = choices.find(({ parent, origin }) => origin + ":" + parent.id === event.target.value);
                onChange(line, choice ? {
                  lineKey: line.key, parentServiceId: choice.parent.id, origin: choice.origin,
                } : null);
              }}
              className="mt-2 min-h-11 w-full rounded-lg border border-neutral-300 bg-white px-2 text-sm text-black"
            >
              <option value="">Cobrar según precio del servicio</option>
              {active && !choices.some(({ parent, origin }) => parent.id === active.parentServiceId && origin === active.origin) && (
                <option value={active.origin + ":" + active.parentServiceId} disabled>Cortesía no válida — revisar</option>
              )}
              {choices.map(({ parent, origin }) => (
                <option key={origin + ":" + parent.id} value={origin + ":" + parent.id}>
                  {origin === "TEFF" ? "Cortesía TEFF" : "Cortesía Rewards"} — {parent.nameEs}
                </option>
              ))}
            </select>
            {line.price === 0 && !active && (
              <p className="mt-1 text-xs text-red-700">Selecciona una cortesía válida o restablece el precio.</p>
            )}
            {!choices.length && !active && (
              <p className="mt-1 text-xs text-neutral-600">No aplica cortesía con esta selección.</p>
            )}
          </div>
        );
      })}
    </section>
  );
}
