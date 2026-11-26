import { auth } from "@/auth";
import { redirect } from "next/navigation";
import Link from "next/link";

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
      <div className="mx-auto max-w-6xl space-y-6">
        <InternalHeader
          userRole={session.user.role}
          userName={session.user.name}
        />

        <header className="rounded-2xl bg-[#254F3B] p-6 text-white">
          <p className="text-xs tracking-[0.25em] text-[#E8D3A0]">
            TEFF BEAUTY SALON
          </p>

          <h1 className="mt-2 text-3xl font-semibold text-[#E8D3A0]">
            TEFF Rewards
          </h1>

          <p className="mt-2 text-sm text-white/80">
            Gestión de membresías, sellos y recompensas.
          </p>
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
