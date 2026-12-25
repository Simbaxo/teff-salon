"use client";

import { useEffect, useRef, useState } from "react";
import { getTeffToday } from "@/lib/datetime";
import MoneyInput from "@/components/MoneyInput";
import StaffServicePicker from "../StaffServicePicker";
import CheckoutServiceCard from "../checkout/[id]/CheckoutServiceCard";
import CheckoutAddonControls from "../checkout/[id]/CheckoutAddonControls";
import CheckoutSummary from "../checkout/[id]/CheckoutSummary";
import InternalNav from "@/components/InternalNav";
import { useRouter } from "next/navigation";
import CheckoutPaymentControls, {
  type CheckoutPaymentMode,
} from "../CheckoutPaymentControls";

import { validateTipPayments } from "@/lib/checkout/validate-tip-payments";
import {
  calculateGelComboPrices,
  isLegacyGelComboDate,
  GEL_MANICURE_ID,
  GEL_PEDICURE_ID,
} from "@/lib/promotions/gel-mani-pedi";
import {
  getStaffServiceCategory,
  sortStaffServices,
  STAFF_SERVICE_CATEGORIES,
} from "@/lib/services/staff-category-style";

type Service = {
  id: number;
  nameEs: string;
  category: string;
  price: number;
  estimatedDuration: number;
};

type Employee = {
  id: number;
  name: string;
  active: boolean;
};

type EmployeeService = {
  employeeId: number;
  serviceId: number;
};

type HistoricalServiceSelection = {
  serviceId: number;
  employeeId: number;
  price: number;
};

type Addon = {
  id: number;
  nameEs: string;
  price: number;
  estimatedDuration: number;
};

type ServiceAddonRelation = {
  serviceId: number;
  addonId: number;
};

type HistoricalAddonSelection = {
  instanceId: string;
  addonId: number;
  serviceId: number;
  price: number;
};

type PaymentMethod = "CASH" | "BOLD" | "TRANSFER";

type HistoricalTip = {
  amount: number;
  paymentMethod: PaymentMethod;
};

type HistoricalSaleEditorProps = {
  userRole: "OWNER" | "RECEPTIONIST";
};

export default function HistoricalSaleEditor({
  userRole,
}: HistoricalSaleEditorProps) {
  const router = useRouter();
  const today = getTeffToday();

  const [services, setServices] = useState<Service[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [employeeServices, setEmployeeServices] = useState<EmployeeService[]>(
    [],
  );

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerNotes, setCustomerNotes] = useState("");
  // Anonymous walk-in customer.
  const [isWalkIn, setIsWalkIn] = useState(false);
  const [date, setDate] = useState("");
  const [startTime, setStartTime] = useState("");

  const [selectedServices, setSelectedServices] = useState<
    HistoricalServiceSelection[]
  >([]);

  const [gelComboOriginalPrices, setGelComboOriginalPrices] = useState<{
    manicure: number;
    pedicure: number;
  } | null>(null);

  const [addons, setAddons] = useState<Addon[]>([]);
  const [serviceAddonRelations, setServiceAddonRelations] = useState<
    ServiceAddonRelation[]
  >([]);

  const [selectedAddons, setSelectedAddons] = useState<
    HistoricalAddonSelection[]
  >([]);

  const [discountMode, setDiscountMode] = useState<"FIXED" | "PERCENT">(
    "FIXED",
  );

  const [discountInput, setDiscountInput] = useState(0);

  const [payments, setPayments] = useState({
    CASH: 0,
    BOLD: 0,
    TRANSFER: 0,
  });

  const [paymentMode, setPaymentMode] = useState<CheckoutPaymentMode>(null);

  const [tipsByEmployee, setTipsByEmployee] = useState<
    Record<number, HistoricalTip>
  >({});

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingNavigationHref, setPendingNavigationHref] = useState<
    string | null
  >(null);
  const previousNavigationFocusRef = useRef<HTMLElement | null>(null);
  const [submitError, setSubmitError] = useState("");

  const [completedSale, setCompletedSale] = useState<{
    saleId: number;
    bookingId: number;
    appointmentIds: number[];
    finalTotal: number;
  } | null>(null);

  // Protect entered customer and transaction information.
  const hasUnsavedChanges =
    completedSale === null &&
    (customerName.trim().length > 0 ||
      customerPhone.trim().length > 0 ||
      customerEmail.trim().length > 0 ||
      customerNotes.trim().length > 0 ||
      isWalkIn ||
      date !== "" ||
      startTime !== "" ||
      selectedServices.length > 0 ||
      selectedAddons.length > 0 ||
      discountInput > 0 ||
      gelComboOriginalPrices !== null ||
      Object.values(payments).some((amount) => amount > 0) ||
      Object.values(tipsByEmployee).some((tip) => tip.amount > 0));

  // Warn before refreshing or closing an unfinished sale.
  useEffect(() => {
    if (!hasUnsavedChanges && !isSubmitting) {
      return;
    }

    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }

    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [hasUnsavedChanges, isSubmitting]);

  // Intercept navigation only when checkout needs protection.
  function handleBeforeNavigate(href: string): boolean {
    if (isSubmitting) return false;

    if (!hasUnsavedChanges) return true;

    // Remember the navigation element that opened the dialog.
    previousNavigationFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    setPendingNavigationHref(href);
    return false;
  }

  function closeNavigationConfirmation() {
    setPendingNavigationHref(null);

    previousNavigationFocusRef.current?.focus();
    previousNavigationFocusRef.current = null;
  }

  function confirmNavigation() {
    if (isSubmitting || !pendingNavigationHref) return;

    const destination = pendingNavigationHref;

    setPendingNavigationHref(null);
    previousNavigationFocusRef.current = null;

    router.push(destination);
  }

  // Calculate the historical sale totals from the selected line items.
  const servicesTotal = selectedServices.reduce(
    (total, service) => total + service.price,
    0,
  );

  const addonsTotal = selectedAddons.reduce(
    (total, addon) => total + addon.price,
    0,
  );

  const subtotal = servicesTotal + addonsTotal;

  const discount =
    discountMode === "PERCENT"
      ? Math.round((subtotal * Math.min(Math.max(discountInput, 0), 100)) / 100)
      : Math.round(Math.min(Math.max(discountInput, 0), subtotal));

  const finalTotal = Math.max(subtotal - discount, 0);

  // Technicians actually participating in this historical visit.
  const visitEmployeeIds = [
    ...new Set(
      selectedServices
        .map((service) => service.employeeId)
        .filter((employeeId) => employeeId > 0),
    ),
  ];

  // Cash tips go directly to the technician.
  // Electronic tips are collected by TEFF.
  const electronicTipTotal = Object.entries(tipsByEmployee).reduce(
    (total, [employeeId, tip]) => {
      if (
        !visitEmployeeIds.includes(Number(employeeId)) ||
        tip.paymentMethod === "CASH"
      ) {
        return total;
      }

      return total + tip.amount;
    },
    0,
  );

  // Prevent historical sales from silently excluding entered tips.
  const hasInvalidTipAssignments = Object.entries(tipsByEmployee).some(
    ([employeeId, tip]) =>
      tip.amount > 0 && !visitEmployeeIds.includes(Number(employeeId)),
  );

  // Include preserved tips so obsolete assignments remain visible.
  const totalTips = Object.values(tipsByEmployee).reduce(
    (total, tip) => total + tip.amount,
    0,
  );

  const directTips = Object.values(tipsByEmployee).reduce(
    (total, tip) => (tip.paymentMethod === "CASH" ? total + tip.amount : total),
    0,
  );

  const amountToCollect = finalTotal + electronicTipTotal;

  const paymentTotal = Object.values(payments).reduce(
    (total, amount) => total + amount,
    0,
  );

  // Match the Bold fee calculation used by Finalizar Servicio.
  // payments.BOLD excludes the customer-paid processing fee.
  const boldBase = payments.BOLD;

  const boldProcessingFee =
    boldBase <= 0 ? 0 : boldBase <= 100000 ? 5000 : Math.round(boldBase * 0.05);

  const boldCustomerCharge = boldBase + boldProcessingFee;

  const remainingPayment = amountToCollect - paymentTotal;

  const remainingBalance = Math.max(remainingPayment, 0);
  const overpayment = Math.max(-remainingPayment, 0);

  // Validate electronic tips against their payment allocations.
  const tipPaymentErrors = validateTipPayments(
    Object.entries(payments).map(([paymentMethod, amount]) => ({
      paymentMethod,
      amount,
    })),
    Object.entries(tipsByEmployee)
      .filter(([employeeId]) => visitEmployeeIds.includes(Number(employeeId)))
      .map(([, tip]) => tip),
  );

  const hasInvalidTipPayments = tipPaymentErrors.length > 0;

  // Validate technician eligibility before recording historical revenue.
  const hasInvalidTechnicianAssignments = selectedServices.some(
    (service) =>
      !employees.some((employee) => employee.id === service.employeeId) ||
      !employeeServices.some(
        (relation) =>
          relation.employeeId === service.employeeId &&
          relation.serviceId === service.serviceId,
      ),
  );

  // Only eligible tips belong in the financial summary.
  const eligibleTotalTips = Object.entries(tipsByEmployee)
    .filter(([employeeId]) => visitEmployeeIds.includes(Number(employeeId)))
    .reduce((total, [, tip]) => total + tip.amount, 0);

  const canCompleteCheckout =
    Boolean(date && startTime) &&
    date <= today &&
    (isWalkIn || customerName.trim().length > 0) &&
    selectedServices.length > 0 &&
    !hasInvalidTechnicianAssignments &&
    !hasInvalidTipAssignments &&
    !hasInvalidTipPayments &&
    finalTotal > 0 &&
    remainingBalance === 0 &&
    overpayment === 0;

  useEffect(() => {
    async function loadFormData() {
      try {
        setIsLoading(true);
        setLoadError("");

        const [
          servicesResponse,
          employeesResponse,
          employeeServicesResponse,
          addonsResponse,
          serviceAddonsResponse,
        ] = await Promise.all([
          fetch("/api/services"),
          fetch("/api/employees"),
          fetch("/api/employee-services"),
          fetch("/api/addons"),
          fetch("/api/service-addons"),
        ]);

        if (
          !servicesResponse.ok ||
          !employeesResponse.ok ||
          !employeeServicesResponse.ok ||
          !addonsResponse.ok ||
          !serviceAddonsResponse.ok
        ) {
          throw new Error("No se pudo cargar la información del salón");
        }

        const [
          servicesData,
          employeesData,
          employeeServicesData,
          addonsData,
          serviceAddonsData,
        ] = await Promise.all([
          servicesResponse.json(),
          employeesResponse.json(),
          employeeServicesResponse.json(),
          addonsResponse.json(),
          serviceAddonsResponse.json(),
        ]);

        setServices(sortStaffServices(servicesData as Service[]));
        setEmployees(employeesData);
        setEmployeeServices(employeeServicesData);
        setAddons(addonsData);
        setServiceAddonRelations(serviceAddonsData);
      } catch (error) {
        console.error(error);

        setLoadError("No se pudo cargar la información necesaria.");
      } finally {
        setIsLoading(false);
      }
    }

    loadFormData();
  }, []);

  // Synchronize recipients without discarding previously entered tips.
  useEffect(() => {
    const eligibleIds = new Set(
      selectedServices
        .map((service) => service.employeeId)
        .filter((employeeId) => employeeId > 0),
    );

    setTipsByEmployee((current) => {
      const next = { ...current };
      let changed = false;

      for (const employeeId of eligibleIds) {
        if (!next[employeeId]) {
          next[employeeId] = {
            amount: 0,
            paymentMethod: "CASH",
          };

          changed = true;
        }
      }

      // Remove obsolete recipients only when their tip is zero.
      for (const employeeIdText of Object.keys(next)) {
        const employeeId = Number(employeeIdText);

        if (!eligibleIds.has(employeeId) && next[employeeId].amount === 0) {
          delete next[employeeId];
          changed = true;
        }
      }

      return changed ? next : current;
    });
  }, [selectedServices, tipsByEmployee]);

  function selectZeroValue(event: React.FocusEvent<HTMLInputElement>) {
    if (event.currentTarget.value === "0") {
      event.currentTarget.select();
    }
  }

  // Allocate the entire balance for a single payment method.
  function selectPaymentMode(mode: Exclude<CheckoutPaymentMode, null>) {
    if (isSubmitting) return;

    setPaymentMode(mode);

    if (mode === "MIXED") return;

    setPayments({
      CASH: mode === "CASH" ? amountToCollect : 0,
      BOLD: mode === "BOLD" ? amountToCollect : 0,
      TRANSFER: mode === "TRANSFER" ? amountToCollect : 0,
    });
  }

  // Preserve independent allocations for mixed payments.
  function updatePayment(paymentMethod: PaymentMethod, amount: number) {
    if (isSubmitting || !Number.isSafeInteger(amount) || amount < 0) {
      return;
    }

    setPayments((current) => ({
      ...current,
      [paymentMethod]: amount,
    }));
  }

  function updateTip(employeeId: number, updates: Partial<HistoricalTip>) {
    setTipsByEmployee((current) => ({
      ...current,
      [employeeId]: {
        ...(current[employeeId] ?? {
          amount: 0,
          paymentMethod: "CASH",
        }),
        ...updates,
      },
    }));
  }

  const gelManicure = selectedServices.find(
    (item) => item.serviceId === GEL_MANICURE_ID,
  );

  const gelPedicure = selectedServices.find(
    (item) => item.serviceId === GEL_PEDICURE_ID,
  );

  const canApplyGelCombo =
    isLegacyGelComboDate(date) &&
    Boolean(gelManicure && gelPedicure) && gelComboOriginalPrices === null;

  function applyGelCombo() {
    if (!isLegacyGelComboDate(date) ||
        !gelManicure || !gelPedicure || gelComboOriginalPrices !== null) {
      return;
    }

    const updated = calculateGelComboPrices(selectedServices);

    if (!updated) {
      setSubmitError("No se pudo aplicar la promoción.");
      return;
    }

    setGelComboOriginalPrices({
      manicure: gelManicure.price,
      pedicure: gelPedicure.price,
    });

    setSelectedServices(updated);
    setSubmitError("");
  }

  function removeGelCombo() {
    if (!gelComboOriginalPrices) return;

    setSelectedServices((current) =>
      current.map((item) => {
        if (item.serviceId === GEL_MANICURE_ID) {
          return { ...item, price: gelComboOriginalPrices.manicure };
        }

        if (item.serviceId === GEL_PEDICURE_ID) {
          return { ...item, price: gelComboOriginalPrices.pedicure };
        }

        return item;
      }),
    );

    setGelComboOriginalPrices(null);
  }

  // Add the selected service with a qualified technician.
  function addService(service: Service) {
    if (isSubmitting) return;

    if (selectedServices.some((item) => item.serviceId === service.id)) {
      return;
    }

    const qualifiedEmployees = employees.filter((employee) =>
      employeeServices.some(
        (relation) =>
          relation.employeeId === employee.id &&
          relation.serviceId === service.id,
      ),
    );

    if (qualifiedEmployees.length === 0) {
      setSubmitError(
        "No hay técnicas habilitadas para realizar este servicio.",
      );
      return;
    }

    setSelectedServices((current) => {
      if (current.some((item) => item.serviceId === service.id)) {
        return current;
      }

      return [
        ...current,
        {
          serviceId: service.id,
          employeeId:
            qualifiedEmployees.length === 1 ? qualifiedEmployees[0].id : 0,
          price: service.price,
        },
      ];
    });

    setSubmitError("");
  }

  function updateSelectedService(
    index: number,
    updates: Partial<HistoricalServiceSelection>,
  ) {
    const editedService = selectedServices[index];

    const affectsCombo =
      gelComboOriginalPrices !== null &&
      editedService !== undefined &&
      (editedService.serviceId === GEL_MANICURE_ID ||
        editedService.serviceId === GEL_PEDICURE_ID) &&
      (updates.price !== undefined || updates.serviceId !== undefined);

    setSelectedServices((current) =>
      current.map((item, itemIndex) => {
        if (itemIndex === index) {
          return { ...item, ...updates };
        }

        if (affectsCombo && gelComboOriginalPrices) {
          if (item.serviceId === GEL_MANICURE_ID) {
            return { ...item, price: gelComboOriginalPrices.manicure };
          }

          if (item.serviceId === GEL_PEDICURE_ID) {
            return { ...item, price: gelComboOriginalPrices.pedicure };
          }
        }

        return item;
      }),
    );

    if (affectsCombo) {
      setGelComboOriginalPrices(null);
    }
  }

  function removeSelectedService(index: number) {
    const serviceId = selectedServices[index]?.serviceId;

    const removingComboService =
      serviceId === GEL_MANICURE_ID || serviceId === GEL_PEDICURE_ID;

    setSelectedServices((current) =>
      current
        .filter((_, itemIndex) => itemIndex !== index)
        .map((item) => {
          if (!removingComboService || !gelComboOriginalPrices) {
            return item;
          }

          if (item.serviceId === GEL_MANICURE_ID) {
            return { ...item, price: gelComboOriginalPrices.manicure };
          }

          if (item.serviceId === GEL_PEDICURE_ID) {
            return { ...item, price: gelComboOriginalPrices.pedicure };
          }

          return item;
        }),
    );

    if (removingComboService) {
      setGelComboOriginalPrices(null);
    }

    if (serviceId !== undefined) {
      setSelectedAddons((current) =>
        current.filter((addon) => addon.serviceId !== serviceId),
      );
    }
  }

  // Add an independent occurrence to its compatible parent service.
  function addAddon(addon: Addon, serviceId: number) {
    if (isSubmitting) return;

    const isCompatible =
      selectedServices.some((service) => service.serviceId === serviceId) &&
      serviceAddonRelations.some(
        (relation) =>
          relation.serviceId === serviceId && relation.addonId === addon.id,
      );

    if (!isCompatible) {
      setSubmitError(
        "Este adicional no es compatible con el servicio seleccionado.",
      );
      return;
    }

    const instanceId = crypto.randomUUID();

    setSelectedAddons((current) => [
      ...current,
      {
        instanceId,
        addonId: addon.id,
        serviceId,
        price: addon.price,
      },
    ]);

    setSubmitError("");
  }

  // Update only the selected add-on occurrence.
  function updateAddonPrice(instanceId: string, price: number) {
    if (isSubmitting || !Number.isSafeInteger(price) || price < 0) {
      return;
    }

    setSelectedAddons((current) =>
      current.map((item) =>
        item.instanceId === instanceId ? { ...item, price } : item,
      ),
    );
  }

  function removeSelectedAddon(instanceId: string) {
    if (isSubmitting) return;

    setSelectedAddons((current) =>
      current.filter((item) => item.instanceId !== instanceId),
    );
  }

  async function submitHistoricalSale() {
    if (isSubmitting) return;

    setSubmitError("");

    if (hasInvalidTipAssignments) {
      setSubmitError(
        "Revisa las propinas asignadas a técnicas que ya no participan en esta venta.",
      );
      return;
    }

    if (hasInvalidTipPayments) {
      setSubmitError(tipPaymentErrors.join(" "));
      return;
    }

    if (gelComboOriginalPrices && !isLegacyGelComboDate(date)) {
      setSubmitError("La promoción Manos y Pies no aplica a esta fecha. Quita la promoción antes de registrar.");
      return;
    }

    if (!date || !startTime) {
      setSubmitError("Selecciona la fecha y hora del servicio.");
      return;
    }

    if (!isWalkIn && !customerName.trim()) {
      setSubmitError(
        "Ingresa el nombre del cliente o selecciona Cliente Sin Cita.",
      );
      return;
    }

    if (selectedServices.length === 0) {
      setSubmitError("Agrega al menos un servicio.");
      return;
    }

    if (selectedServices.some((service) => service.employeeId <= 0)) {
      setSubmitError("Todos los servicios deben tener una técnica asignada.");
      return;
    }

    if (discount < 0 || discount > subtotal) {
      setSubmitError("El descuento no es válido.");
      return;
    }

    if (finalTotal <= 0) {
      setSubmitError("El total de la venta debe ser mayor que $0.");
      return;
    }

    if (paymentTotal !== amountToCollect) {
      setSubmitError(
        "Los pagos deben coincidir exactamente con el total a cobrar.",
      );
      return;
    }

    const confirmed = window.confirm(
      `Esta venta se registrará como completada el ${date} a las ${startTime}. ¿Deseas continuar?`,
    );

    if (!confirmed) {
      return;
    }

    try {
      setIsSubmitting(true);

      const response = await fetch("/api/historical-sales", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          customerName,
          customerPhone,
          customerEmail,
          customerNotes,
          isWalkIn,
          date,
          startTime,

          services: selectedServices.map((service) => ({
            serviceId: service.serviceId,
            employeeId: service.employeeId,
            price: service.price,
          })),

          addons: selectedAddons.map((addon) => ({
            addonId: addon.addonId,
            serviceId: addon.serviceId,
            price: addon.price,
          })),

          discountTotal: discount,

          payments: (Object.entries(payments) as [PaymentMethod, number][])
            .filter(([, amount]) => amount > 0)
            .map(([paymentMethod, amount]) => ({
              paymentMethod,
              amount,
            })),

          tips: Object.entries(tipsByEmployee)
            .filter(
              ([employeeId, tip]) =>
                visitEmployeeIds.includes(Number(employeeId)) && tip.amount > 0,
            )
            .map(([employeeId, tip]) => ({
              employeeId: Number(employeeId),
              amount: tip.amount,
              paymentMethod: tip.paymentMethod,
            })),
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || "No se pudo registrar la venta anterior.",
        );
      }

      setCompletedSale(data);
    } catch (error) {
      setSubmitError(
        error instanceof Error
          ? error.message
          : "No se pudo registrar la venta anterior.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  if (isLoading) {
    return (
      <div className="mt-6 space-y-5">
        <InternalNav userRole={userRole} />

        <div className="rounded-xl bg-white p-5 shadow-sm">
          <p className="text-neutral-500">Cargando información...</p>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="mt-6 space-y-5">
        <InternalNav userRole={userRole} />

        <div className="rounded-xl bg-white p-5 shadow-sm">
          <p className="text-red-700">{loadError}</p>
        </div>
      </div>
    );
  }

  if (completedSale) {
    return (
      <div className="mt-6 space-y-5">
        <InternalNav userRole={userRole} />

        <div className="rounded-xl bg-white p-6 text-center shadow-sm">
          <p className="text-2xl font-bold text-black">
            Venta anterior registrada ✅
          </p>

          <p className="mt-2 text-neutral-500">
            La cita y la información financiera fueron guardadas correctamente.
          </p>

          <div className="mt-6 rounded-xl bg-neutral-100 p-4">
            <p className="text-sm text-neutral-500">
              Venta #{completedSale.saleId}
            </p>

            <p className="mt-1 text-2xl font-bold text-black">
              ${completedSale.finalTotal.toLocaleString("es-CO")}
            </p>

            <p className="mt-2 text-sm text-neutral-500">
              {completedSale.appointmentIds.length}{" "}
              {completedSale.appointmentIds.length === 1
                ? "servicio registrado"
                : "servicios registrados"}
            </p>
          </div>

          <button
            type="button"
            onClick={() => router.push("/staff")}
            className="mt-6 min-h-12 rounded-xl bg-[#1F5A43] px-6 py-3 text-sm font-semibold text-white"
          >
            Volver a la agenda
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-6 grid min-w-0 grid-cols-1 items-start gap-5 pb-44 lg:grid-cols-[minmax(0,1fr)_340px] lg:pb-0 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 lg:col-span-2">
        <InternalNav
          userRole={userRole}
          onBeforeNavigate={handleBeforeNavigate}
        />
      </div>
      <div className="min-w-0 space-y-5">
        <div className="rounded-xl bg-white p-5 shadow-sm">
          <h2 className="text-xl font-bold text-black">
            Información de la Venta
          </h2>

          <div className="mt-4 grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
            <div className="min-w-0">
              <label
                htmlFor="historical-date"
                className="block text-sm font-semibold text-black"
              >
                Fecha
              </label>

              <input
                id="historical-date"
                type="date"
                max={today}
                value={date}
                onChange={(event) => setDate(event.target.value)}
                className="mt-2 block w-full min-w-0 max-w-full rounded-xl border border-neutral-300 bg-white px-3 py-3 text-base text-black"
              />
            </div>

            <div className="min-w-0">
              <label
                htmlFor="historical-time"
                className="block text-sm font-semibold text-black"
              >
                Hora
              </label>

              <input
                id="historical-time"
                type="time"
                value={startTime}
                onChange={(event) => setStartTime(event.target.value)}
                className="mt-2 block w-full min-w-0 max-w-full rounded-xl border border-neutral-300 bg-white px-3 py-3 text-base text-black"
              />
            </div>
          </div>
        </div>

        <div className="rounded-xl bg-white p-5 shadow-sm">
          <h2 className="text-xl font-bold text-black">Cliente</h2>

          <p className="mt-1 text-sm text-neutral-500">
            El teléfono es opcional. Si ingresas uno que ya existe, TEFF usará
            el perfil del cliente existente.
          </p>

          <label className="mt-4 flex cursor-pointer items-center gap-3 rounded-xl border border-neutral-200 bg-neutral-50 p-4">
            <input
              type="checkbox"
              checked={isWalkIn}
              onChange={(event) => {
                const checked = event.target.checked;

                setIsWalkIn(checked);

                if (checked) {
                  setCustomerName("");
                  setCustomerPhone("");
                  setCustomerEmail("");
                }
              }}
              className="h-5 w-5"
            />

            <div>
              <p className="font-semibold text-black">Cliente Sin Cita</p>

              <p className="mt-1 text-sm text-neutral-500">
                Usa esta opción cuando el cliente no proporciona nombre ni
                información de contacto.
              </p>
            </div>
          </label>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div>
              <label
                htmlFor="historical-customer-name"
                className="block text-sm font-semibold text-black"
              >
                Nombre
              </label>

              <input
                id="historical-customer-name"
                type="text"
                disabled={isWalkIn}
                value={customerName}
                onChange={(event) => setCustomerName(event.target.value)}
                className="mt-2 w-full rounded-xl border border-neutral-300 bg-white px-4 py-3 text-black disabled:bg-neutral-100 disabled:text-neutral-400"
                placeholder="Nombre del cliente"
              />
            </div>

            <div>
              <label
                htmlFor="historical-customer-phone"
                className="block text-sm font-semibold text-black"
              >
                Teléfono (opcional)
              </label>

              <input
                id="historical-customer-phone"
                type="tel"
                disabled={isWalkIn}
                value={customerPhone}
                onChange={(event) => setCustomerPhone(event.target.value)}
                className="mt-2 w-full rounded-xl border border-neutral-300 bg-white px-4 py-3 text-black"
                placeholder="+57 300 000 0000 (opcional)"
              />
            </div>

            <div>
              <label
                htmlFor="historical-customer-email"
                className="block text-sm font-semibold text-black"
              >
                Correo
              </label>

              <input
                id="historical-customer-email"
                type="email"
                disabled={isWalkIn}
                value={customerEmail}
                onChange={(event) => setCustomerEmail(event.target.value)}
                className="mt-2 w-full rounded-xl border border-neutral-300 bg-white px-4 py-3 text-black"
                placeholder="Opcional"
              />
            </div>

            <div>
              <label
                htmlFor="historical-customer-notes"
                className="block text-sm font-semibold text-black"
              >
                Notas
              </label>

              <input
                id="historical-customer-notes"
                type="text"
                value={customerNotes}
                onChange={(event) => setCustomerNotes(event.target.value)}
                className="mt-2 w-full rounded-xl border border-neutral-300 bg-white px-4 py-3 text-black"
                placeholder="Opcional"
              />
            </div>
          </div>
        </div>

        <div className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm sm:p-5">
          <h2 className="text-lg font-bold text-black">Servicios realizados</h2>

          <p className="mt-1 text-sm text-neutral-500">
            Agrega los servicios realizados, sus adicionales y las técnicas
            responsables.
          </p>

          <div className="mt-4 space-y-3">
            {selectedServices.length === 0 && (
              <p className="rounded-xl border border-dashed border-neutral-300 p-4 text-center text-sm text-neutral-500">
                No hay servicios agregados.
              </p>
            )}

            {selectedServices.map((selection, index) => {
              const service = services.find(
                (item) => item.id === selection.serviceId,
              );

              if (!service) return null;

              const qualifiedEmployees = employees.filter((employee) =>
                employeeServices.some(
                  (relation) =>
                    relation.employeeId === employee.id &&
                    relation.serviceId === selection.serviceId,
                ),
              );

              const compatibleAddons = addons.filter((addon) =>
                serviceAddonRelations.some(
                  (relation) =>
                    relation.serviceId === selection.serviceId &&
                    relation.addonId === addon.id,
                ),
              );

              // Adapt historical add-ons to the shared card format.
              const serviceAddons = selectedAddons
                .filter((addon) => addon.serviceId === selection.serviceId)
                .map((selection) => ({
                  instanceId: selection.instanceId,
                  bookedPrice: selection.price,
                  addon: {
                    id: selection.addonId,
                    nameEs:
                      addons.find((addon) => addon.id === selection.addonId)
                        ?.nameEs ?? `Adicional #${selection.addonId}`,
                  },
                }));

              return (
                <CheckoutServiceCard
                  key={selection.serviceId}
                  serviceName={service.nameEs}
                  category={service.category}
                  price={selection.price}
                  employeeId={selection.employeeId}
                  employeeName={
                    employees.find(
                      (employee) => employee.id === selection.employeeId,
                    )?.name
                  }
                  eligibleTechnicians={qualifiedEmployees}
                  attributedCheckoutEnabled={true}
                  disabled={isSubmitting}
                  onPriceChange={(price) => {
                    if (
                      !isSubmitting &&
                      Number.isSafeInteger(price) &&
                      price >= 0
                    ) {
                      updateSelectedService(index, { price });
                    }
                  }}
                  onEmployeeChange={(employeeId) => {
                    if (
                      !isSubmitting &&
                      qualifiedEmployees.some(
                        (employee) => employee.id === employeeId,
                      )
                    ) {
                      updateSelectedService(index, { employeeId });
                    }
                  }}
                  onRemove={() => {
                    if (!isSubmitting) {
                      removeSelectedService(index);
                    }
                  }}
                >
                  <CheckoutAddonControls
                    serviceName={service.nameEs}
                    servicePrice={selection.price}
                    addons={serviceAddons}
                    availableAddons={compatibleAddons}
                    disabled={isSubmitting}
                    onAdd={(addon) => addAddon(addon, selection.serviceId)}
                    onRemove={removeSelectedAddon}
                    onPriceChange={updateAddonPrice}
                  />
                </CheckoutServiceCard>
              );
            })}

            <StaffServicePicker
              services={services}
              selectedServiceIds={selectedServices.map(
                (item) => item.serviceId,
              )}
              onSelect={addService}
              disabled={isSubmitting}
            />
          </div>
        </div>

        <div className="rounded-xl bg-white p-5 shadow-sm">
          <h2 className="text-lg font-bold text-black">
            Beneficios y descuentos
          </h2>

          <div className="mt-4 space-y-3">
            {(canApplyGelCombo || gelComboOriginalPrices !== null) && (
              <div className="rounded-xl border border-[#D6DDCF] bg-[#F0F4EE] p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[#254F3B]">
                      {gelComboOriginalPrices !== null
                        ? "✓ Promoción aplicada"
                        : "Promoción disponible"}
                    </p>

                    <h3 className="mt-1 font-semibold text-black">
                      💅 Promo Manos y Pies Semi
                    </h3>

                    <p className="mt-1 text-xs text-neutral-600">
                      Manicura Gel + Pedicura Gel
                    </p>
                  </div>

                  <span className="text-lg font-bold text-[#1F5A43]">
                    $100.000
                  </span>
                </div>

                {gelComboOriginalPrices === null ? (
                  <button
                    type="button"
                    disabled={isSubmitting || !canApplyGelCombo}
                    onClick={applyGelCombo}
                    className="mt-3 min-h-11 w-full rounded-lg bg-[#1F5A43] px-4 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    Aplicar promoción
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={removeGelCombo}
                    className="mt-3 min-h-11 w-full rounded-lg border border-[#1F5A43] bg-white px-4 text-sm font-semibold text-[#1F5A43] disabled:opacity-50"
                  >
                    Quitar promoción
                  </button>
                )}
              </div>
            )}

            <details className="rounded-xl border border-neutral-200 bg-white">
              <summary className="cursor-pointer rounded-xl p-4">
                <span className="font-semibold text-black">Descuento</span>

                <span
                  className={`ml-2 text-sm ${
                    discount > 0
                      ? "font-semibold text-[#1F5A43]"
                      : "text-neutral-500"
                  }`}
                >
                  {discount > 0
                    ? `-$${discount.toLocaleString("es-CO")}`
                    : "Sin descuento aplicado"}
                </span>
              </summary>

              <div className="space-y-4 border-t border-neutral-200 p-4">
                <div className="grid grid-cols-2 gap-2">
                  {(["FIXED", "PERCENT"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      disabled={isSubmitting}
                      aria-pressed={discountMode === mode}
                      onClick={() => {
                        if (discountMode !== mode) {
                          setDiscountMode(mode);
                          setDiscountInput(0);
                        }
                      }}
                      className={`min-h-11 rounded-lg px-3 text-sm font-semibold ${
                        discountMode === mode
                          ? "bg-[#1F5A43] text-white"
                          : "border border-neutral-300 bg-white text-black"
                      } disabled:opacity-50`}
                    >
                      {mode === "FIXED" ? "Valor fijo ($)" : "Porcentaje (%)"}
                    </button>
                  ))}
                </div>

                <div>
                  <p className="text-xs font-medium text-neutral-500">
                    {discountMode === "FIXED"
                      ? "Valor del descuento (COP)"
                      : "Porcentaje del descuento (%)"}
                  </p>

                  <MoneyInput
                    value={discountInput}
                    onChange={(amount) => {
                      if (!isSubmitting && Number.isFinite(amount)) {
                        setDiscountInput(
                          Math.max(
                            0,
                            Math.min(
                              amount,
                              discountMode === "PERCENT" ? 100 : subtotal,
                            ),
                          ),
                        );
                      }
                    }}
                    min={0}
                    max={discountMode === "PERCENT" ? 100 : subtotal}
                    step={discountMode === "PERCENT" ? 0.01 : 1}
                    aria-label="Descuento"
                    showCopHint={false}
                    className="mt-2 min-h-12 w-full rounded-lg border border-neutral-300 bg-white px-4 text-black"
                  />
                </div>

                {discount > 0 && (
                  <div className="flex items-center justify-between gap-3 rounded-lg bg-green-50 p-3">
                    <div>
                      <p className="text-xs text-neutral-600">
                        Descuento aplicado
                      </p>

                      <p className="font-bold text-[#1F5A43]">
                        -${discount.toLocaleString("es-CO")}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => setDiscountInput(0)}
                      className="min-h-11 rounded-lg px-3 text-sm font-semibold text-red-700 disabled:opacity-50"
                    >
                      Quitar
                    </button>
                  </div>
                )}
              </div>
            </details>
          </div>
        </div>

        <details
          open={hasInvalidTipAssignments || undefined}
          className="rounded-xl border border-neutral-200 bg-white shadow-sm"
        >
          <summary className="cursor-pointer rounded-xl p-4">
            <span className="font-semibold text-black">Propinas</span>

            <span className="ml-2 text-sm text-neutral-500">
              {totalTips > 0
                ? `$${totalTips.toLocaleString("es-CO")}`
                : "Sin propinas"}
            </span>

            {hasInvalidTipAssignments && (
              <span className="ml-2 text-xs font-semibold text-amber-700">
                Revisión pendiente
              </span>
            )}
          </summary>

          <div className="space-y-3 border-t border-neutral-200 p-4">
            {Object.keys(tipsByEmployee).length === 0 && (
              <p className="text-sm text-neutral-500">
                Agrega un servicio y selecciona una técnica para registrar
                propinas.
              </p>
            )}

            {Object.entries(tipsByEmployee).map(([employeeIdText, tip]) => {
              const employeeId = Number(employeeIdText);

              const employeeName =
                employees.find((employee) => employee.id === employeeId)
                  ?.name ?? `Técnica #${employeeId}`;

              const isEligible = visitEmployeeIds.includes(employeeId);

              return (
                <div
                  key={employeeId}
                  className={`rounded-xl border p-3 ${
                    isEligible
                      ? "border-neutral-200 bg-white"
                      : "border-amber-300 bg-amber-50"
                  }`}
                >
                  <p className="font-semibold text-black">{employeeName}</p>

                  {!isEligible && (
                    <p className="mt-2 text-xs text-amber-800">
                      Esta técnica ya no participa en la venta. Revisa la
                      propina antes de registrar.
                    </p>
                  )}

                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="min-w-0">
                      <p className="mb-1 text-xs font-medium text-neutral-500">
                        Valor de la propina
                      </p>

                      <MoneyInput
                        value={tip.amount}
                        onChange={(amount) => {
                          if (
                            !isSubmitting &&
                            Number.isSafeInteger(amount) &&
                            amount >= 0
                          ) {
                            updateTip(employeeId, { amount });
                          }
                        }}
                        min={0}
                        step={1000}
                        showCopHint={false}
                        aria-label={`Propina de ${employeeName}`}
                        className="min-h-12 w-full rounded-lg border border-neutral-300 px-3 text-black"
                      />
                    </div>

                    <div className="min-w-0">
                      <p className="mb-1 text-xs font-medium text-neutral-500">
                        Método de pago
                      </p>

                      <select
                        value={tip.paymentMethod}
                        disabled={isSubmitting}
                        aria-label={`Método de propina de ${employeeName}`}
                        onChange={(event) =>
                          updateTip(employeeId, {
                            paymentMethod: event.target.value as PaymentMethod,
                          })
                        }
                        className="min-h-12 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm text-black"
                      >
                        <option value="CASH">Efectivo</option>
                        <option value="BOLD">Bold / Tarjeta</option>
                        <option value="TRANSFER">Transferencia</option>
                      </select>
                    </div>
                  </div>

                  {tip.amount > 0 && isEligible && (
                    <p className="mt-2 text-xs text-neutral-500">
                      {tip.paymentMethod === "CASH"
                        ? "Entregada directamente a la técnica."
                        : "Incluida en el cobro al cliente."}
                    </p>
                  )}

                  {!isEligible && tip.amount > 0 && (
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => {
                        if (
                          window.confirm(
                            "¿Deseas quitar esta propina? Deberás registrarla nuevamente para la técnica correspondiente.",
                          )
                        ) {
                          updateTip(employeeId, { amount: 0 });
                        }
                      }}
                      className="mt-3 text-sm font-semibold text-red-700"
                    >
                      Quitar propina
                    </button>
                  )}
                </div>
              );
            })}

            {totalTips > 0 && (
              <div className="space-y-2 border-t border-neutral-200 pt-3 text-sm">
                <div className="flex justify-between gap-3">
                  <span className="text-neutral-600">
                    Propinas directas registradas
                  </span>

                  <span className="font-medium text-black">
                    ${directTips.toLocaleString("es-CO")}
                  </span>
                </div>

                <div className="flex justify-between gap-3">
                  <span className="text-neutral-600">
                    Incluidas en el cobro
                  </span>

                  <span className="font-medium text-black">
                    ${electronicTipTotal.toLocaleString("es-CO")}
                  </span>
                </div>

                <div className="flex justify-between gap-3 border-t border-neutral-200 pt-2">
                  <span className="font-semibold text-black">
                    Total propinas registradas
                  </span>

                  <span className="font-bold text-[#1F5A43]">
                    ${totalTips.toLocaleString("es-CO")}
                  </span>
                </div>

                {hasInvalidTipAssignments && (
                  <p className="text-xs font-medium text-amber-800">
                    Existen propinas pendientes de revisión. Resuélvelas antes
                    de registrar la venta.
                  </p>
                )}
              </div>
            )}
          </div>
        </details>

        <div className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm sm:p-5">
          <CheckoutPaymentControls
            paymentMode={paymentMode}
            payments={payments}
            remainingBalance={remainingBalance}
            boldProcessingFee={boldProcessingFee}
            boldCustomerCharge={boldCustomerCharge}
            disabled={isSubmitting}
            validationErrors={tipPaymentErrors}
            onSelectMode={selectPaymentMode}
            onUpdatePayment={updatePayment}
            onClearPayments={() => {
              if (!isSubmitting) {
                setPayments({
                  CASH: 0,
                  BOLD: 0,
                  TRANSFER: 0,
                });
              }
            }}
          />
        </div>
      </div>

      {/* Shared financial summary for historical transactions. */}
      <aside
        id="historical-checkout-summary"
        className="min-w-0 scroll-mt-4 space-y-3 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto"
      >
        <div className="rounded-xl border border-neutral-200 bg-white p-4">
          <p className="text-sm font-semibold text-black">Registro histórico</p>

          <p className="mt-1 text-sm text-neutral-600">
            {date && startTime
              ? `${date} · ${startTime}`
              : "Selecciona la fecha y hora del servicio."}
          </p>

          <p className="mt-2 text-xs text-neutral-500">
            La venta se incluirá en los reportes de la fecha seleccionada.
          </p>
        </div>

        {(hasInvalidTechnicianAssignments || hasInvalidTipAssignments) && (
          <div
            role="alert"
            className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
          >
            <p className="font-semibold">
              Revisa la información antes de registrar
            </p>

            {hasInvalidTechnicianAssignments && (
              <p>Selecciona una técnica habilitada para cada servicio.</p>
            )}

            {hasInvalidTipAssignments && (
              <p>
                Revisa las propinas de las técnicas que ya no participan en esta
                venta.
              </p>
            )}
          </div>
        )}

        <CheckoutSummary
          servicesTotal={servicesTotal}
          addonsTotal={addonsTotal}
          subtotal={subtotal}
          discount={discount}
          loyaltyDiscount={0}
          finalTotal={finalTotal}
          electronicTip={electronicTipTotal}
          totalTips={eligibleTotalTips}
          boldProcessingFee={boldProcessingFee}
          amountDue={amountToCollect}
          amountPaid={paymentTotal}
          remainingBalance={remainingBalance}
          overpayment={overpayment}
          canCompleteCheckout={canCompleteCheckout}
          isSubmitting={isSubmitting}
          onComplete={submitHistoricalSale}
          actionLabel="Registrar venta anterior"
          submittingLabel="Registrando venta..."
          readyLabel="✓ Listo para registrar la venta"
          showMobileAction={false}
        />

        {submitError && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700"
          >
            {submitError}
          </div>
        )}
      </aside>

      {pendingNavigationHref !== null && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              closeNavigationConfirmation();
              return;
            }

            if (event.key !== "Tab") return;

            const buttons =
              event.currentTarget.querySelectorAll<HTMLButtonElement>(
                "button:not(:disabled)",
              );

            const firstButton = buttons[0];
            const lastButton = buttons[buttons.length - 1];

            if (!firstButton || !lastButton) return;

            if (event.shiftKey && document.activeElement === firstButton) {
              event.preventDefault();
              lastButton.focus();
            } else if (
              !event.shiftKey &&
              document.activeElement === lastButton
            ) {
              event.preventDefault();
              firstButton.focus();
            }
          }}
        >
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="historical-exit-title"
            aria-describedby="historical-exit-description"
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-2xl">
              ⚠️
            </div>

            <h2
              id="historical-exit-title"
              className="mt-4 text-xl font-bold text-black"
            >
              ¿Salir sin guardar?
            </h2>

            <p
              id="historical-exit-description"
              className="mt-2 text-sm leading-relaxed text-neutral-600"
            >
              Los datos ingresados se perderán. La venta anterior no será
              registrada.
            </p>

            <div className="mt-6 flex flex-col gap-3">
              <button
                type="button"
                autoFocus
                onClick={closeNavigationConfirmation}
                className="min-h-12 rounded-xl bg-[#1F5A43] px-4 py-3 font-semibold text-white"
              >
                Continuar editando
              </button>

              <button
                type="button"
                disabled={isSubmitting}
                onClick={confirmNavigation}
                className="min-h-12 rounded-xl border border-red-200 px-4 py-3 font-semibold text-red-700 hover:bg-red-50 disabled:opacity-40"
              >
                Salir sin guardar
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Persistent historical registration controls on mobile. */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-neutral-200 bg-white px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-lg lg:hidden">
        <div className="mx-auto max-w-2xl space-y-2">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs text-neutral-500">
                Total de la venta anterior
              </p>

              <p className="text-2xl font-bold tabular-nums text-[#1F5A43]">
                ${(amountToCollect + boldProcessingFee).toLocaleString("es-CO")}
              </p>
            </div>

            <p
              className={`text-right text-xs font-semibold ${
                canCompleteCheckout ? "text-[#1F5A43]" : "text-amber-700"
              }`}
            >
              {canCompleteCheckout
                ? "✓ Listo para registrar"
                : remainingBalance > 0
                  ? `Saldo: $${remainingBalance.toLocaleString("es-CO")}`
                  : overpayment > 0
                    ? `Excedente: $${overpayment.toLocaleString("es-CO")}`
                    : "Revisa la venta"}
            </p>
          </div>

          <button
            type="button"
            disabled={!canCompleteCheckout || isSubmitting}
            onClick={submitHistoricalSale}
            className="min-h-12 w-full rounded-xl bg-[#1F5A43] px-4 py-3 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isSubmitting ? "Registrando venta..." : "Registrar venta anterior"}
          </button>

          <button
            type="button"
            onClick={() =>
              document
                .getElementById("historical-checkout-summary")
                ?.scrollIntoView({
                  behavior: "smooth",
                  block: "start",
                })
            }
            className="w-full py-1 text-center text-xs font-semibold text-neutral-600"
          >
            Ver resumen de venta
          </button>
        </div>
      </div>
    </div>
  );
}
