"use client";
import { useState, useRef, type ReactNode } from "react";
import { X, type LucideIcon } from "lucide-react";

export function CajaDialog({
  label,
  icon: Icon,
  children,
  wide = false,
}: {
  label: string;
  icon: LucideIcon;
  children: ReactNode;
  wide?: boolean;
}) {
  const [opened, setOpened] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <div className="group min-w-0">
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          setOpened(true);
          ref.current?.showModal();
        }}
        className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl border border-neutral-200 bg-white px-2 py-3 text-sm font-semibold text-[#1F5A43] shadow-sm hover:bg-emerald-50"
      >
        <Icon size={18} className="shrink-0" />
        {label}
      </button>
      <p className="mt-1 hidden text-center text-xs font-semibold text-amber-800 group-has-[[data-pending=true]]:block">
        Pendiente de revisión
      </p>
      <dialog
        ref={ref}
        aria-label={label}
        onCancel={(e) => {
          if (e.currentTarget.querySelector("[data-saving=true]"))
            e.preventDefault();
        }}
        className={
          "m-auto max-h-[90dvh] w-[calc(100%-1rem)] overflow-y-auto overscroll-contain rounded-2xl bg-white text-neutral-900 shadow-xl backdrop:bg-black/50 " +
          (wide ? "max-w-3xl" : "max-w-xl")
        }
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-neutral-100 bg-white px-4 py-1">
          <span className="text-xs font-bold uppercase tracking-widest text-[#1F5A43]">
            Caja · TEFF
          </span>
          <button
            type="button"
            aria-label="Cerrar"
            className="grid size-11 place-items-center rounded-full hover:bg-neutral-100 group-has-[[data-saving=true]]:opacity-40"
            onClick={() => {
              if (!ref.current?.querySelector("[data-saving=true]"))
                ref.current?.close();
            }}
          >
            <X size={20} />
          </button>
        </div>
        {(!wide || opened) && children}
      </dialog>
    </div>
  );
}
