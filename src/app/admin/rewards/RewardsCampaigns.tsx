import type { OwnerRewardsCampaigns } from "@/lib/loyalty/owner-rewards-campaigns";
import type { RewardUtilization } from "@/lib/loyalty/owner-rewards-analytics";

function Metric({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-xl bg-[#F0F2E9] p-3 sm:p-4">
      <dt className="text-xs text-neutral-600 sm:text-sm">{label}</dt>
      <dd className="mt-1 break-words text-xl font-semibold text-[#254F3B]">
        {typeof value === "number" ? value.toLocaleString("es-CO") : value}
      </dd>
    </div>
  );
}

export default function RewardsCampaigns({
  campaigns,
  birthday,
}: {
  campaigns: OwnerRewardsCampaigns;
  birthday: RewardUtilization;
}) {
  const { referrals } = campaigns;
  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-neutral-200 bg-white p-5">
        <h2 className="text-lg font-semibold text-[#254F3B]">
          Compras y regreso a 30 días
        </h2>
        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Metric label="Miembros con compras" value={campaigns.buyers} />
          <Metric label="Primera compra como miembro" value={campaigns.firstVisits} />
          <Metric label="Regresaron en 30 días" value={campaigns.returnedIn30Days} />
          <Metric
            label="Tasa de regreso a 30 días"
            value={campaigns.returnRate === null ? "—" : `${campaigns.returnRate}%`}
          />
        </dl>
        <p className="mt-3 text-xs text-neutral-600">
          Base de la tasa: {campaigns.observedFirstVisits.toLocaleString("es-CO")} miembros
          cuya primera compra del período ya tiene 30 días de seguimiento.
          El regreso se cuenta en otro día.
        </p>
      </section>

      <section className="rounded-2xl border border-neutral-200 bg-white p-5">
        <h2 className="text-lg font-semibold text-[#254F3B]">Referidos</h2>
        <p className="mt-2 text-sm text-neutral-600">
          Inscripciones por invitación durante el período y su avance hasta hoy.
        </p>
        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Metric label="Inscripciones" value={referrals.signups} />
          <Metric label="Primera compra elegible" value={referrals.qualifyingVisits} />
          <Metric label="Recompensas utilizadas" value={referrals.redeemed} />
          <Metric
            label="Ventas elegibles netas"
            value={`$${referrals.netQualifiedSales.toLocaleString("es-CO")}`}
          />
        </dl>
        <p className="mt-3 text-xs text-neutral-600">
          Las ventas incluyen la primera compra que generó la recompensa y
          que conserva el mínimo requerido después de devoluciones.
        </p>
      </section>

      <section className="rounded-2xl border border-neutral-200 bg-white p-5">
        <h2 className="text-lg font-semibold text-[#254F3B]">Cumpleaños</h2>
        <p className="mt-2 text-sm text-neutral-600">
          Recompensas emitidas durante el período y su estado hasta hoy.
        </p>
        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Metric label="Emitidas" value={birthday.issued} />
          <Metric label="Utilizadas" value={birthday.redeemed} />
          <Metric label="Vencidas" value={birthday.expired} />
        </dl>
      </section>
    </div>
  );
}
