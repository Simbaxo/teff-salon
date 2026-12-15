"use client";
import { useRouter } from "next/navigation";
import { useRef, useEffect, useTransition, type ReactNode } from "react";
export default function CustomerSearchForm({
  children,
}: {
  children: ReactNode;
}) {
  const router = useRouter(),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [pending, start] = useTransition();
  useEffect(() => () => clearTimeout(timer.current), []);
  function submit(form: HTMLFormElement, delay = 0) {
    clearTimeout(timer.current);
    const params = new URLSearchParams();
    new FormData(form).forEach((v, k) => {
      if (v) params.set(k, String(v));
    });
    timer.current = setTimeout(
      () =>
        start(() =>
          router.replace("/staff/customers?" + params, { scroll: false }),
        ),
      delay,
    );
  }
  return (
    <form
      className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm"
      aria-busy={pending}
      onChange={(e) =>
        submit(
          e.currentTarget,
          e.target instanceof HTMLInputElement && e.target.type === "search"
            ? 400
            : 0,
        )
      }
      onSubmit={(e) => {
        e.preventDefault();
        submit(e.currentTarget);
      }}
    >
      {children}
      <span className="sr-only" role="status">
        {pending ? "Buscando…" : ""}
      </span>
    </form>
  );
}
