import { auth } from "@/auth";
import { redirect } from "next/navigation";
import InternalHeader from "@/components/InternalHeader";
import AdminNav from "@/components/AdminNav";
import PayrollPageClient from "./PayrollPageClient";

export default async function PayrollPage() {
    const session = await auth();

    // Payroll information is restricted to the Owner.
    if (!session?.user || session.user.role !== "OWNER") {
        redirect("/login");
    }

    return (
        <main className="min-h-screen bg-neutral-100 p-4 text-neutral-900 md:p-6">
            <div className="mx-auto max-w-6xl">
                <div className="space-y-4 print:hidden">
                    <InternalHeader
                        userRole="OWNER"
                        userName={session.user.name}
                    />
                    <AdminNav userRole="OWNER" />
                </div>
                <PayrollPageClient />
            </div>
        </main>
    );
}
