"use client";

import { useCallback, useEffect, useState } from "react";
import { cashboxAlertText, exceedsCashLimit } from "@/lib/cashbox/threshold";
import CashMovementForm from "./CashMovementForm";
import PurchaseForm from "./PurchaseForm";
import { CajaDialog } from "./CajaDialog";
import CajaHistory, { LastCount } from "./CajaHistory";
import {
  ShoppingBag,
  ArrowRightLeft,
  HandCoins,
  Calculator,
  RefreshCw,
  Wallet,
} from "lucide-react";
import TechnicianLoanForm from "./TechnicianLoanForm";
import CashCountForm from "./CashCountForm";

import CashboxActivationForm from "./CashboxActivationForm";

type CashboxData =
  | {
      initialized: false;
      readOnly: true;
    }
  | {
      initialized: true;
      readOnly: true;
      cashboxId: number;
      openedAt: string;
      openingBalance: number;
      cashSales: number;
      cashSalesCount: number;
      otherCashIn: number;
      cashOut: number;
      balance: number;
      today: { day: string; sales: number; incoming: number; outgoing: number };
    };

function formatCOP(amount: number): string {
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("es-CO", {
    dateStyle: "long",
    timeZone: "America/Bogota",
  }).format(new Date(value));
}

export default function CashboxDashboard({ userRole }: { userRole: string }) {
  const [cashbox, setCashbox] = useState<CashboxData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);

  const loadCashbox = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/cashbox", {
        cache: "no-store",
        signal,
      });
      if (!response.ok)
        throw new Error("No se pudo consultar la caja de efectivo.");
      const data: CashboxData = await response.json();
      if (signal?.aborted) return;
      if (typeof data.initialized !== "boolean")
        throw new Error("La respuesta de caja no es válida.");
      if (data.initialized) {
        const amounts = [
          data.openingBalance,
          data.cashSales,
          data.cashSalesCount,
          data.otherCashIn,
          data.cashOut,
          data.balance,
          data.today?.sales,
          data.today?.incoming,
          data.today?.outgoing,
        ];
        if (
          amounts.some((v) => !Number.isSafeInteger(v) || v < 0) ||
          data.openingBalance +
            data.cashSales +
            data.otherCashIn -
            data.cashOut !==
            data.balance
        )
          throw new Error("Los valores de caja requieren revisión.");
      }
      setCashbox(data);
      setHistoryRefreshKey((k) => k + 1);
    } catch (cause) {
      if (!signal?.aborted)
        setError(
          cause instanceof Error
            ? cause.message
            : "No se pudo actualizar la caja.",
        );
    } finally {
      if (!signal?.aborted) setIsLoading(false);
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) void loadCashbox(controller.signal);
    });
    return () => controller.abort();
  }, [loadCashbox]);
  const refreshCashbox = () => {
    setIsLoading(true);
    setError("");
    return loadCashbox();
  };

  if (isLoading && !cashbox) {
    return (
      <section
        className="mt-8 rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm"
        aria-live="polite"
      >
        <p className="text-neutral-600">Consultando saldo de caja...</p>
      </section>
    );
  }

  if (error && !cashbox?.initialized) {
    return (
      <section
        className="mt-8 rounded-2xl border border-red-200 bg-white p-6 shadow-sm"
        role="alert"
      >
        <h2 className="text-lg font-semibold text-red-700">
          No se pudo cargar la caja
        </h2>

        <p className="mt-2 text-neutral-700">{error}</p>

        <button
          type="button"
          onClick={() => void refreshCashbox()}
          className="mt-4 rounded-lg bg-black px-4 py-2 text-sm font-medium text-white"
        >
          Reintentar
        </button>
      </section>
    );
  }

  if (!cashbox) {
    return null;
  }

  if (!cashbox.initialized) {
    return (
      <section className="mt-8 rounded-2xl border border-amber-200 bg-white p-6 shadow-sm">
        <h2 className="text-xl font-semibold text-black">
          Caja pendiente de activación
        </h2>

        <p className="mt-3 text-neutral-600">
          La caja de efectivo todavía no está activada. El propietario debe
          registrar el conteo físico inicial antes de comenzar.
        </p>

        {userRole === "OWNER" ? (
          <CashboxActivationForm onActivated={refreshCashbox} />
        ) : (
          <p className="mt-3 text-sm text-amber-800">
            Solo el propietario puede activar la caja.
          </p>
        )}
      </section>
    );
  }

  const { today } = cashbox;
  return (
    <div className="space-y-4 text-neutral-900">
      {error && (
        <p role="alert" className="rounded-xl bg-amber-50 p-3 text-amber-900">
          {error} El saldo puede estar desactualizado. Pulsa Actualizar saldo.
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl bg-[#1F5A43] p-5 text-white shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-medium">
              <Wallet size={19} className="text-[#efd598]" />
              Saldo disponible
            </h2>
            <button
              disabled={isLoading}
              aria-label="Actualizar saldo"
              title="Actualizar saldo"
              onClick={() => void refreshCashbox()}
              className="grid size-11 place-items-center rounded-full bg-white/10"
            >
              <RefreshCw
                className={isLoading ? "animate-spin" : ""}
                size={18}
              />
            </button>
          </div>
          <p
            aria-live="polite"
            className="mb-3 text-3xl font-bold tracking-tight sm:text-4xl"
          >
            {formatCOP(cashbox.balance)}
          </p>
          {userRole === "OWNER" &&
            !error &&
            exceedsCashLimit(cashbox.balance) && (
              <p
                role="status"
                className="mb-3 rounded-lg bg-amber-100 px-3 py-2 text-sm font-semibold text-amber-950"
              >
                {cashboxAlertText}
              </p>
            )}
          <details className="border-t border-white/20 pt-3 text-sm">
            <summary className="cursor-pointer text-emerald-50">
              Acumulado desde el {formatDate(cashbox.openedAt)}
            </summary>
            <dl className="mt-3 space-y-2">
              {[
                ["Saldo inicial", cashbox.openingBalance],
                [
                  "Ventas en efectivo (" + cashbox.cashSalesCount + ")",
                  cashbox.cashSales,
                ],
                ["Otras entradas", cashbox.otherCashIn],
                ["Salidas", cashbox.cashOut],
              ].map(([label, n]) => (
                <div key={label} className="flex flex-wrap justify-between">
                  <dt>{label}</dt>
                  <dd>{formatCOP(Number(n))}</dd>
                </div>
              ))}
            </dl>
          </details>
        </section>
        <div className="space-y-3">
          <section className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
            <h2 className="mb-2 text-sm font-bold">
              Actividad de hoy · {formatDate(today.day + "T12:00:00-05:00")}
            </h2>
            <div className="flex flex-wrap gap-2">
              {[
                { label: "Ventas en efectivo", n: today.sales },
                { label: "Otras entradas", n: today.incoming },
                { label: "Salidas", n: today.outgoing },
              ].map(({ label, n }) => (
                <div key={label} className="grow">
                  <p className="text-xs text-neutral-600">{label}</p>
                  <strong
                    className={
                      "text-sm " +
                      (label === "Salidas" ? "text-rose-700" : "text-[#1F5A43]")
                    }
                  >
                    {formatCOP(n)}
                  </strong>
                </div>
              ))}
            </div>
          </section>
          <LastCount key={historyRefreshKey} />
        </div>
      </div>
      <section
        aria-label="Acciones de caja"
        className={
          "grid gap-2 " +
          (userRole === "OWNER"
            ? "grid-cols-2 md:grid-cols-4"
            : "grid-cols-2 sm:grid-cols-3")
        }
      >
        <CajaDialog label="Registrar compra" icon={ShoppingBag}>
          <PurchaseForm onPurchaseRecorded={refreshCashbox} />
        </CajaDialog>
        {userRole === "OWNER" && (
          <CajaDialog label="Movimiento de caja" icon={ArrowRightLeft}>
            <CashMovementForm onMovementRecorded={refreshCashbox} />
          </CajaDialog>
        )}
        <CajaDialog label="Préstamo a técnica" icon={HandCoins}>
          <TechnicianLoanForm onLoanRecorded={refreshCashbox} />
        </CajaDialog>
        <CajaDialog label="Contar efectivo" icon={Calculator}>
          <CashCountForm
            expectedBalance={cashbox.balance}
            onCountRecorded={refreshCashbox}
          />
        </CajaDialog>
      </section>
      <CajaHistory key={historyRefreshKey} />
    </div>
  );
}
