import Link from "next/link";
import Image from "next/image";
import { redirect } from "next/navigation";
import { ArrowLeft, LockKeyhole, CalendarDays } from "lucide-react";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import InternalHeader from "@/components/InternalHeader";
import AdminNav from "@/components/AdminNav";
import { getRewardsLaunchBlockers } from "@/lib/loyalty/owner-program-launch";
import { loadLoyaltyProgram } from "@/lib/loyalty/program-repository";
import RewardsSettingsForm from "./RewardsSettingsForm";
import RewardsLifecycleControls from "./RewardsLifecycleControls";
import RewardsCampaignControls from "./RewardsCampaignControls";

export const dynamic = "force-dynamic";

function formatDate(value: Date | null) {
  if (!value) return "No registrado";

  return new Intl.DateTimeFormat("es-CO", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Bogota",
  }).format(value);
}

export default async function RewardsSettingsPage() {
  const session = await auth();

  if (!session?.user || session.user.role !== "OWNER") {
    redirect("/login");
  }

  const configuration = await prisma.$transaction((tx) =>
    loadLoyaltyProgram(tx, "SHARED"),
  );

  const program = configuration.success ? configuration.data : null;

  const statusLabel =
    program?.status === "ACTIVE"
      ? "Activo"
      : program?.status === "PAUSED"
        ? "Pausado"
        : "Borrador";

  return (
    <main className="min-h-screen bg-neutral-100 px-4 py-6 text-neutral-900 sm:px-6">
      <div className="mx-auto max-w-4xl space-y-6">
        <InternalHeader
          userRole={session.user.role}
          userName={session.user.name}
        />

        <AdminNav userRole={session.user.role} />

        <Link
          href="/admin/rewards"
          prefetch={false}
          className="inline-flex items-center gap-2 text-sm font-medium text-[#254F3B]"
        >
          <ArrowLeft size={18} />
          Volver a TEFF Rewards
        </Link>

        <header className="rounded-2xl bg-[#254F3B] p-5 text-white sm:p-7">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs tracking-[0.14em] text-[#E8D3A0]">
                TEFF REWARDS · ADMINISTRACIÓN
              </p>

              <h1 className="mt-2 text-3xl font-semibold text-[#E8D3A0] sm:text-4xl">
                Configuración
              </h1>

              <p className="mt-2 text-sm leading-relaxed text-white/80">
                Reglas, beneficios y estado del programa.
              </p>

              {program && (
                <p className="mt-4 text-xs text-white/70">
                  Versión {program.version}
                </p>
              )}
            </div>

            <Image
              src="/images/brand/teff-emblem-gold.png"
              alt=""
              width={76}
              height={76}
              className="h-14 w-14 shrink-0 object-contain sm:h-20 sm:w-20"
            />
          </div>
        </header>

        {!program ? (
          <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-amber-900">
            <h2 className="font-semibold">Configuración no disponible</h2>

            <p className="mt-2 text-sm">
              {!configuration.success
                ? configuration.message
                : "No se encontró el programa."}
            </p>
          </section>
        ) : (
          <>
            {/* Program lifecycle */}

            <section className="rounded-2xl border border-neutral-200 bg-white p-5">
              <h2 className="text-lg font-semibold text-[#254F3B]">
                Estado del programa
              </h2>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <span
                  className={`rounded-full px-4 py-2 text-sm font-semibold ${
                    program.status === "ACTIVE"
                      ? "bg-[#E8EDE3] text-[#254F3B]"
                      : program.status === "PAUSED"
                        ? "bg-[#F3EBDD] text-[#806330]"
                        : "bg-neutral-100 text-neutral-600"
                  }`}
                >
                  {statusLabel}
                </span>
              </div>
              <div className="mt-4">
                <RewardsLifecycleControls
                  key={program.version}
                  status={program.status}
                  version={program.version}
                  launchBlockers={
                    program.status === "DRAFT"
                      ? getRewardsLaunchBlockers(program)
                      : []
                  }
                />
              </div>
              <p className="mt-4 text-sm leading-relaxed text-neutral-600">
                {program.status === "ACTIVE"
                  ? "El programa permite nuevas inscripciones, acumulación de sellos y redenciones elegibles."
                  : program.status === "PAUSED"
                    ? "Los miembros conservan sus beneficios existentes, sujetos a su vigencia y elegibilidad."
                    : "El programa todavía no está disponible para los clientes."}
              </p>

              <div className="mt-5 space-y-3 border-t border-neutral-200 pt-4">
                <div className="flex items-center gap-3 text-sm">
                  <CalendarDays size={18} className="shrink-0 text-[#254F3B]" />

                  <span className="text-neutral-600">Fecha de lanzamiento</span>

                  <span className="ml-auto text-right font-medium">
                    {formatDate(program.launchedAt)}
                  </span>
                </div>

                {program.pausedAt && (
                  <div className="flex justify-between gap-3 text-sm">
                    <span className="text-neutral-600">
                      Última pausa registrada
                    </span>

                    <span className="text-right font-medium">
                      {formatDate(program.pausedAt)}
                    </span>
                  </div>
                )}
              </div>
            </section>

            <RewardsCampaignControls
              key={program.version}
              version={program.version}
              birthdayPaused={program.birthdayCampaignPaused}
              referralPaused={program.referralCampaignPaused}
            />

            {/* Configuration safeguard */}

            <section className="flex items-start gap-3 rounded-xl border border-[#E8D3A0] bg-[#FAF6EC] p-4 text-[#806330]">
              <LockKeyhole size={22} className="mt-0.5 shrink-0" />

              <div>
                <p className="text-sm font-semibold">Configuración protegida</p>

                <p className="mt-2 text-xs leading-relaxed sm:text-sm">
                  Los cambios requieren validación administrativa. Las
                  recompensas ya emitidas conservan sus condiciones originales.
                </p>
              </div>
            </section>

            <RewardsSettingsForm
              key={program.version}
              version={program.version}
              initial={{
                minimumQualifyingPurchase: program.minimumQualifyingPurchase,

                welcomeDiscountEnabled: program.welcomeDiscountEnabled,

                welcomeDiscountPercent: program.welcomeDiscountPercent,

                welcomeMaximumDiscount: program.welcomeMaximumDiscount,

                welcomeMinimumPurchase: program.welcomeMinimumPurchase,

                welcomeValidityDays: program.welcomeValidityDays,

                rewardDiscountPercent: program.rewardDiscountPercent,

                rewardMaximumDiscount: program.rewardMaximumDiscount,

                rewardMinimumPurchase: program.rewardMinimumPurchase,

                rewardValidityDays: program.rewardValidityDays,
              }}
              protectedSettings={{
                stampsRequired: program.stampsRequired,

                maximumStampsPerDay: program.maximumStampsPerDay,

                stampInactivityDays: program.stampInactivityDays,

                maximumRedemptionsPerDay: program.maximumRedemptionsPerDay,

                protectTechnicianCommissions:
                  program.protectTechnicianCommissions,

                allowDiscountStacking: program.allowDiscountStacking,

                earnStampsOnRedemption: program.earnStampsOnRedemption,

                allowRewardAccumulation: program.allowRewardAccumulation,
              }}
            />
          </>
        )}

        <footer className="pb-4 text-center text-xs text-neutral-500">
          Administración exclusiva del propietario.
        </footer>
      </div>
    </main>
  );
}
