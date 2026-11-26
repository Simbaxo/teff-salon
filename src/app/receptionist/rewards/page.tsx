import { auth } from "@/auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import Image from "next/image";

import InternalHeader from "@/components/InternalHeader";
import { canManageStaff } from "@/lib/auth-roles";
import { isLoyaltyAuthEnabled } from "@/lib/loyalty/auth-enabled";

import RewardsStaffClient from "./RewardsStaffClient";

export const dynamic = "force-dynamic";

export default async function ReceptionistRewardsPage() {
  const session = await auth();

  if (!session?.user || !canManageStaff(session.user.role)) {
    redirect("/login");
  }

  const enabled = isLoyaltyAuthEnabled();

  return (
    <main className="min-h-screen bg-neutral-100 p-4 text-neutral-900 sm:p-6">
      <div className="mx-auto max-w-6xl space-y-5">
        <InternalHeader
          userRole={session.user.role}
          userName={session.user.name}
        />

        <header className="flex items-center justify-between gap-4 rounded-2xl bg-[#254F3B] p-4 text-white sm:p-5">
          <div className="min-w-0">
            <p className="text-[10px] tracking-[0.2em] text-[#E8D3A0]">
              PROGRAMA DE FIDELIZACIÓN
            </p>

            <h1 className="mt-1 text-2xl font-semibold text-[#E8D3A0]">
              TEFF Rewards
            </h1>

            <p className="mt-1 text-xs text-white/80 sm:text-sm">
              Membresías, sellos y recompensas.
            </p>
          </div>

          <Image
            src="/images/brand/teff-emblem-gold.png"
            alt=""
            width={64}
            height={64}
            className="h-12 w-12 shrink-0 object-contain sm:h-16 sm:w-16"
          />
        </header>

        {enabled ? (
          <RewardsStaffClient />
        ) : (
          <section className="rounded-2xl border border-neutral-200 bg-white p-6">
            <h2 className="text-xl font-semibold">Programa no disponible</h2>

            <p className="mt-2 text-sm text-neutral-600">
              TEFF Rewards estará disponible después de su activación oficial.
            </p>

            <Link
              href="/receptionist"
              className="mt-4 inline-flex rounded-xl border border-neutral-300 px-4 py-3 text-sm font-medium"
            >
              Volver a Recepción
            </Link>
          </section>
        )}
      </div>
    </main>
  );
}
