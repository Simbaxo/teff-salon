"use client";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { History } from "./History";
import { Weekly } from "./Weekly";
import { Detail } from "./Detail";
export default function SalesPageClient({
  userRole,
}: {
  userRole: "OWNER" | "RECEPTIONIST";
}) {
  const params = useSearchParams(),
    owner = userRole === "OWNER";
  const [weekly, tab] = useState(params.get("tab") === "weekly"),
    [sale, open] = useState(Number(params.get("saleId")) || 0),
    [key, reload] = useState(0);
  return (
    <div className="space-y-4 text-neutral-900">
      <div className="grid grid-cols-2 rounded-2xl bg-neutral-200/80 p-1 text-sm font-bold">
        {["Historial de ventas", "Revisión semanal"].map((l, i) => (
          <button
            key={l}
            className="min-h-12 rounded-xl px-1 text-neutral-600 aria-pressed:bg-white aria-pressed:text-[#1f5a43] aria-pressed:shadow-sm"
            aria-pressed={weekly === !!i}
            onClick={() => tab(!!i)}
          >
            {l}
          </button>
        ))}
      </div>
      <div hidden={weekly}>
        <History owner={owner} open={open} revision={key} active={!weekly} />
      </div>
      <div hidden={!weekly}>
        <Weekly open={open} revision={key} active={weekly} />
      </div>
      {sale > 0 && (
        <Detail
          id={sale}
          owner={owner}
          close={() => {
            open(0);
            if (params.get("saleId")) {
              const u = new URL(location.href);
              u.searchParams.delete("saleId");
              window.history.replaceState(null, "", u);
            }
          }}
          saved={() => reload((k) => k + 1)}
        />
      )}
    </div>
  );
}
