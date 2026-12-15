import { getTeffToday } from "@/lib/datetime";
import { auth } from "@/auth";
import { redirect } from "next/navigation";
import InternalHeader from "@/components/InternalHeader";
import AdminNav from "@/components/AdminNav";
import ExpensesWorkspace from "./ExpensesWorkspace";

export default async function ExpensesPage() {
  const session = await auth();

  if (!session?.user || session.user.role !== "OWNER") {
    redirect("/login");
  }

  return (
    <main className="min-h-screen bg-neutral-100 p-4 md:p-6">
      <div className="mx-auto max-w-6xl space-y-4 text-neutral-900">
        <InternalHeader
          userRole={session.user.role}
          userName={session.user.name}
        />
        <AdminNav userRole={session.user.role} />
        <ExpensesWorkspace today={getTeffToday()} />
      </div>
    </main>
  );
}
