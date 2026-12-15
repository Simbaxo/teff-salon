import { auth } from "@/auth";
import { redirect } from "next/navigation";
import ReceptionistPageClient from "./ReceptionistPageClient";
import InternalHeader from "@/components/InternalHeader";
export default async function ReceptionistPage() {
  const session = await auth();

  // Reception operations are available to the owner and receptionist
  if (
    !session?.user ||
    !["OWNER", "RECEPTIONIST"].includes(session.user.role)
  ) {
    redirect("/login");
  }

  return (
    <main className="min-h-screen bg-neutral-100 px-3 py-4 sm:p-6">
      <div className="mx-auto max-w-7xl">
        <InternalHeader
          userRole={session.user.role}
          userName={session.user.name}
        />

        <ReceptionistPageClient
          owner={session.user.role === "OWNER"}
          name={session.user.name?.trim().split(/\s+/)[0] || ""}
        />
      </div>
    </main>
  );
}
