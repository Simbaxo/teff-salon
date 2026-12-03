import { auth } from "@/auth";
import { redirect } from "next/navigation";
import HistoricalSaleEditor from "./HistoricalSaleEditor";

export default async function HistoricalSalePage() {
  const session = await auth();

  // Historical financial entry is restricted to Owner and Receptionist.
  if (
    !session?.user ||
    (session.user.role !== "OWNER" && session.user.role !== "RECEPTIONIST")
  ) {
    redirect("/login");
  }

  return (
    <main className="min-h-screen bg-neutral-100 px-3 py-4 sm:p-6">
      <div className="mx-auto max-w-7xl">
        <div>
          <h1 className="text-3xl font-bold text-black">
            Registrar Servicio Anterior
          </h1>

          <p className="mt-2 text-neutral-600">
            Registra una cita y venta que ya ocurrió en el salón.
          </p>
        </div>

        <HistoricalSaleEditor userRole={session.user.role} />
      </div>
    </main>
  );
}
