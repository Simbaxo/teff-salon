import Link from "next/link";

import {
  ShieldAlert,
  Users,
  Settings,
  ClipboardList,
  History,
  Bell,
  ChevronRight,
} from "lucide-react";

type Props = {
  pendingReviewCases: number;
  membershipDirectoryEnabled: boolean;
};

export default function RewardsAdministration({
  pendingReviewCases,
  membershipDirectoryEnabled,
}: Props) {
  const modules = [
    {
      label: "Casos de revisión",
      description:
        pendingReviewCases === 0
          ? "Sin casos pendientes"
          : pendingReviewCases === 1
            ? "1 caso pendiente"
            : `${pendingReviewCases} casos pendientes`,

      Icon: ShieldAlert,
      href: "/admin/rewards/reviews",
      enabled: true,
      alert: pendingReviewCases > 0,
    },
    {
      label: "Membresías",
      description: "Consultar clientes",
      Icon: Users,
      href: membershipDirectoryEnabled
        ? "/staff/customers?filter=members"
        : "/staff/customers",
      enabled: true,
      alert: false,
    },
    {
      label: "Configuración",
      description: "Reglas del programa",
      Icon: Settings,
      href: "/admin/rewards/settings",
      enabled: true,
      alert: false,
    },
    {
      label: "Auditoría",
      description: "Historial administrativo",
      Icon: ClipboardList,
      href: "/admin/rewards/audit",
      enabled: true,
      alert: false,
    },
    {
      label: "Importación histórica",
      description: "Visitas anteriores",
      Icon: History,
      href: "/admin/rewards/history",
      enabled: false,
      alert: false,
    },
    {
      label: "Notificaciones",
      description: "Comunicaciones",
      Icon: Bell,
      href: "/admin/rewards/notifications",
      enabled: false,
      alert: false,
    },
  ];

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-neutral-900">
          Administración
        </h2>

        <p className="mt-1 text-sm text-neutral-500">
          Gestiona el programa TEFF Rewards.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {modules.map((item) => {
          const content = (
            <>
              <div className="flex items-center justify-between gap-2">
                <div
                  className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                    item.alert
                      ? "bg-[#F3EBDD] text-[#806330]"
                      : "bg-[#E8EDE3] text-[#254F3B]"
                  }`}
                >
                  <item.Icon size={22} />
                </div>

                {item.enabled && (
                  <ChevronRight size={19} className="shrink-0 text-[#254F3B]" />
                )}
              </div>

              <p className="mt-3 break-words text-sm font-semibold text-neutral-900 sm:text-base">
                {item.label}
              </p>

              <p
                className={`mt-1 text-xs leading-relaxed sm:text-sm ${
                  item.alert ? "font-medium text-[#806330]" : "text-neutral-500"
                }`}
              >
                {item.description}
              </p>

              {!item.enabled && (
                <p className="mt-3 text-xs text-neutral-400">Próximamente</p>
              )}
            </>
          );

          if (item.enabled) {
            return (
              <Link
                key={item.label}
                href={item.href}
                prefetch={false}
                className={`block min-w-0 rounded-2xl border bg-white p-4 transition-colors hover:border-[#254F3B] hover:bg-[#F8FAF6] ${
                  item.alert ? "border-[#D8BE83]" : "border-neutral-200"
                }`}
              >
                {content}
              </Link>
            );
          }

          return (
            <div
              key={item.label}
              className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-4"
            >
              {content}
            </div>
          );
        })}
      </div>
    </section>
  );
}
