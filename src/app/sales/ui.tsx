import { useState, useEffect, type ReactNode } from "react";
import { money, methods } from "@/lib/sales/report";
import type { Receipt } from "@/lib/sales/history";
export const panel =
  "rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm sm:p-5";
export const field =
  "min-h-11 min-w-0 w-full rounded-xl border border-neutral-200 bg-white px-3 text-base";
export const btn =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-neutral-200 bg-white px-3 text-sm font-semibold text-[#1f5a43] disabled:opacity-50 aria-pressed:border-[#1f5a43] aria-pressed:bg-[#1f5a43] aria-pressed:text-white";
export const primary =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#1f5a43] px-4 text-sm font-semibold text-white disabled:opacity-40";
export function Row({ label, value }: { label: ReactNode; value: number }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-3 py-1 text-sm">
      <span>{label}</span>
      <b className="tabular-nums">{money(value)}</b>
    </div>
  );
}
export function Tag({ children }: { children: ReactNode }) {
  return (
    <span className="inline-block rounded-lg bg-[#eaf4ee] px-2 py-1 text-xs font-semibold text-[#1f5a43]">
      {children}
    </span>
  );
}
export function Tags({ s }: { s: Receipt }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {s.payments.map((p) => (
        <Tag key={p.id}>{methods[p.paymentMethod] || p.paymentMethod}</Tag>
      ))}
      {s.group && <Tag>Grupal</Tag>}
      {s.reward && <Tag>TEFF Rewards</Tag>}
      {s.discountTotal > 0 && <Tag>Descuento {money(s.discountTotal)}</Tag>}
      {s.tips.length > 0 && (
        <Tag>Propina {money(s.tips.reduce((n, t) => n + t.amount, 0))}</Tag>
      )}
      {s.historical && <Tag>Histórica</Tag>}
    </div>
  );
}
export async function read<T>(url: string, opts?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...opts });
  if (!res.ok)
    throw Error(
      (await res.json().catch(() => null))?.error ||
        "No se pudo completar la consulta. Intenta de nuevo.",
    );
  return res.json();
}
export function useData<T>(
  url: string,
  key: number,
): { data?: T; error?: string } {
  const [state, set] = useState<{
    url: string;
    key: number;
    data?: T;
    error?: string;
  }>();
  useEffect(() => {
    if (!url) return;
    const cancel = new AbortController();
    read<T>(url, { signal: cancel.signal })
      .then((data) => {
        if (!cancel.signal.aborted) set({ url, key, data });
      })
      .catch((e) => {
        if (!cancel.signal.aborted) set({ url, key, error: e.message });
      });
    return () => cancel.abort();
  }, [url, key]);
  return state?.url === url && state.key === key ? state : {};
}
