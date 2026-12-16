"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

type AdminLinkProps = {
  href: string;
  label: string;
  pathname: string;
};

function AdminLink({ href, label, pathname }: AdminLinkProps) {
  const isActive =
    href === "/admin"
      ? pathname === "/admin"
      : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <Link
      href={href}
      prefetch={false}
      aria-current={isActive ? "page" : undefined}
      className={`flex min-h-11 flex-auto items-center justify-center rounded-xl px-1 text-xs sm:text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#205943] active:translate-y-px ${
        isActive
          ? "bg-[#205943] text-white shadow-[inset_0_-3px_0_#e5c780]"
          : "text-neutral-700 hover:bg-emerald-50 hover:text-[#205943]"
      }`}
    >
      {label}
    </Link>
  );
}

type AdminNavProps = {
  userRole: string;
};

export default function AdminNav({ userRole }: AdminNavProps) {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Administración"
      className="grid grid-cols-3 gap-1 rounded-2xl border border-neutral-200 bg-white p-1 shadow-sm sm:flex sm:flex-wrap"
    >
      <AdminLink href="/admin" label="Resumen" pathname={pathname} />

      <AdminLink
        href="/admin/technicians"
        label="Técnicas"
        pathname={pathname}
      />

      {/* Employee management is strictly OWNER-only. */}
      {userRole === "OWNER" && (
        <AdminLink
          href="/admin/employees"
          label="Personal"
          pathname={pathname}
        />
      )}

      {/* Payroll navigation is strictly OWNER-only. */}
      {userRole === "OWNER" && (
        <AdminLink href="/admin/payroll" label="Nómina" pathname={pathname} />
      )}

      {/* Financial reports and expenses are OWNER-only. */}
      {userRole === "OWNER" && (
        <AdminLink
          href="/admin/expenses"
          label="Finanzas"
          pathname={pathname}
        />
      )}
      {/* Marketing analytics is OWNER-only. */}
      {userRole === "OWNER" && (
        <AdminLink
          href="/admin/marketing"
          label="Marketing"
          pathname={pathname}
        />
      )}

      {/* Rewards administration is OWNER-only. */}
      {userRole === "OWNER" && (
        <AdminLink href="/admin/rewards" label="Rewards" pathname={pathname} />
      )}
    </nav>
  );
}
