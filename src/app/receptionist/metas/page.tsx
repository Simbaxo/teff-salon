import { auth } from "@/auth";
import { redirect } from "next/navigation";
import Goals from "../Goals";
export default async function TeamDisplay() {
  const user = (await auth())?.user;
  if (!user || !["OWNER", "RECEPTIONIST"].includes(user.role))
    redirect("/login");
  return (
    <main className="min-h-dvh bg-[#f5f5f0] p-3 sm:p-6 text-neutral-900">
      <div className="max-w-6xl mx-auto">
        <Goals owner={false} display />
      </div>
    </main>
  );
}
