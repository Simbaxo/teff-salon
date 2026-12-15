import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getTeffToday, addTeffDays } from "@/lib/datetime";
import { iso } from "@/lib/employees/center";
import { auth } from "@/auth";
import { redirect } from "next/navigation";
import InternalHeader from "@/components/InternalHeader";
import AdminNav from "@/components/AdminNav";
import EmployeesManager from "./EmployeesManager";

export default async function EmployeesPage() {
  const session = await auth();

  if (!session?.user || session.user.role !== "OWNER") {
    redirect("/login");
  }

  const today = getTeffToday();
  const due = await prisma.staffFile.findMany({
    where: {
      archived: false,
      employee: { active: true },
      expires: { lte: new Date(addTeffDays(today, 30)) },
    },
    orderBy: { expires: "asc" },
    select: {
      id: true,
      kind: true,
      expires: true,
      employee: { select: { id: true, name: true } },
    },
  });
  return (
    <main className="min-h-screen bg-neutral-100 p-4 text-neutral-900 md:p-6">
      <div className="mx-auto max-w-6xl space-y-4">
        <InternalHeader userRole="OWNER" userName={session.user.name} />
        <AdminNav userRole="OWNER" />
        {due.length > 0 && (
          <details className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <summary className="cursor-pointer font-bold">
              Documentos vencidos o por vencer en 30 días · {due.length}
            </summary>
            {due.map((d) => (
              <Link
                key={d.id}
                className="block py-2 underline"
                href={"/admin/employees/" + d.employee.id + "?tab=3"}
                prefetch={false}
              >
                {d.employee.name} · {d.kind} · {iso(d.expires!)}
              </Link>
            ))}
          </details>
        )}
        <EmployeesManager />
      </div>
    </main>
  );
}
