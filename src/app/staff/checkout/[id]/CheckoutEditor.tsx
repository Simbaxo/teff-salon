"use client";

import { useEffect, useRef, useState } from "react";
import MoneyInput from "@/components/MoneyInput";
import { getTeffToday } from "@/lib/datetime";
import { removalPolicyActive, removalPolicyError, type RemovalClaim, type RemovalLine } from "@/lib/checkout/removal-policy";
import ComplimentaryRemovalControls, { type RemovalDraftClaim } from "./ComplimentaryRemovalControls";
import LoyaltyCheckoutPanel, {
  type CheckoutLoyaltyPreview,
} from "./LoyaltyCheckoutPanel";
import Link from "next/link";
import StaffServicePicker from "../../StaffServicePicker";
import CheckoutServiceCard from "./CheckoutServiceCard";
import CheckoutAddonControls from "./CheckoutAddonControls";
import { calculateBoldProcessingFee } from "@/lib/checkout/bold-processing-fee";
import { validateTipPayments } from "@/lib/checkout/validate-tip-payments";
import type {
  CheckoutAddonAssignment,
  CheckoutServiceAssignment,
} from "@/lib/checkout/types";
import CheckoutPaymentControls from "../../CheckoutPaymentControls";
import CheckoutSummary from "./CheckoutSummary";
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

// Service data received from the original appointment.
type BookedCheckoutService = {
  bookedPrice: number;
  service: {
    id: number;
    nameEs: string;
  };
};

// Service selected for checkout, including technician attribution.
type CheckoutService = BookedCheckoutService & {
  appointmentId: number | null;
  employeeId: number;
};

// Represents an active service available in the salon enu
type AvailableService = {
  id: number;
  nameEs: string;
  category: string;
  price: number;
  estimatedDuration: number;
};

// Represents an active add-on available in the salon menu
type AvailableAddon = {
  id: number;
  nameEs: string;
  price: number;
  estimatedDuration: number;
};

// Connects a service to an add-on that is allowed for that service
type ServiceAddonRelation = {
  serviceId: number;
  addonId: number;
};

// Add-on data received from the original appointment.
type BookedCheckoutAddon = {
  id?: number;
  bookedPrice: number;
  addon: {
    id: number;
    nameEs: string;
  };
};

type CheckoutAddon = BookedCheckoutAddon & {
  // Unique identifier for each add-on occurrence.
  instanceId: string;

  // Original appointment ownership, when booked in advance.
  appointmentId: number | null;

  // Service responsible for this add-on's revenue.
  parentServiceId: number | null;
};

type CheckoutVisitAppointment = {
  id: number;
  employeeId: number;

  employee: {
    id: number;
    name: string;
  };

  appointmentServices: BookedCheckoutService[];
  appointmentAddons: BookedCheckoutAddon[];
};

type QualifiedTechnician = {
  id: number;
  name: string;
  employeeServices: {
    serviceId: number;
  }[];
};

type CheckoutEditorProps = {
  appointmentId: number;
  visitAppointments: CheckoutVisitAppointment[];
  attributedCheckoutEnabled: boolean;
  loyaltyCheckoutEnabled: boolean;
  qualifiedTechnicians: QualifiedTechnician[];
  initialDraft?: CheckoutDraft;
  onStageVisit?: (payload: CheckoutPayload, draft: CheckoutDraft) => void;
  onExitGroupVisit?: () => void;
};

// Payment methods currently accepted by TEFF
type PaymentMethod = "CASH" | "BOLD" | "TRANSFER";

// Editor-only state. Never send this draft to the payment endpoint.
export type CheckoutDraft = {
  services: CheckoutService[];
  addons: CheckoutAddon[];
  discountMode: "FIXED" | "PERCENT";
  discountInput: number | "";
  gelComboOriginalPrices: { manicure: number; pedicure: number } | null;
  payments: Record<PaymentMethod, number>;
  paymentMode: PaymentMethod | "MIXED" | null;
  tipsByEmployee: Record<
    number,
    { amount: number; paymentMethod: PaymentMethod }
  >;
  rewardId: number | null;
  removalClaims?: RemovalDraftClaim[];
};

export type CheckoutPayload = {
  appointmentId: number;
  appointmentIds: number[];
  serviceIds: number[];
  addonIds: number[];
  servicePrices: { serviceId: number; price: number }[];
  addonPrices: { instanceId: string; addonId: number; price: number }[];
  discountTotal: number;
  loyaltyRewardId?: number;
  complimentaryRemovalClaims?: RemovalClaim[];
  serviceAssignments?: CheckoutServiceAssignment[];
  addonAssignments?: CheckoutAddonAssignment[];
  payments: { paymentMethod: PaymentMethod; amount: number }[];
  tips: { employeeId: number; paymentMethod: PaymentMethod; amount: number }[];
};

// Information returned after the sale is successfully saved
type CompletedSale = {
  saleId: number;
  finalTotal: number;
  commissionAmount: number;

  loyalty?: {
    redeemedRewardId: number | null;
    loyaltyDiscountTotal: number;
    stampAwarded: boolean;
    issuedRewardCount: number;
  };
};

export default function CheckoutEditor({
  appointmentId,
  visitAppointments,
  attributedCheckoutEnabled,
  loyaltyCheckoutEnabled,
  qualifiedTechnicians,
  initialDraft,
  onStageVisit,
  onExitGroupVisit,
}: CheckoutEditorProps) {
  const checkoutActionLabel = onStageVisit
    ? initialDraft
      ? "Guardar cambios"
      : "Agregar al grupo"
    : "Finalizar venta";
  const [gelComboOriginalPrices, setGelComboOriginalPrices] = useState<{
    manicure: number;
    pedicure: number;
  } | null>(initialDraft?.gelComboOriginalPrices ?? null);
  const [recentlyAddedServiceId, setRecentlyAddedServiceId] = useState<
    number | null
  >(null);

  const selectedServiceRefs = useRef<Record<number, HTMLDivElement | null>>({});
  // Preserve the appointment and original technician for each service.
  const [selectedServices, setSelectedServices] = useState<CheckoutService[]>(
    () =>
      initialDraft?.services ??
      visitAppointments.flatMap((visitAppointment) =>
        visitAppointment.appointmentServices.map((item) => ({
          ...item,
          appointmentId: visitAppointment.id,
          employeeId: visitAppointment.employeeId,
        })),
      ),
  );

  // Identify booked add-ons using their actual database record IDs.
  // Each add-on occurrence has its own independent identifier.
  const [selectedAddons, setSelectedAddons] = useState<CheckoutAddon[]>(
    () =>
      initialDraft?.addons ??
      visitAppointments.flatMap((visitAppointment) =>
        visitAppointment.appointmentAddons.map((item) => ({
          ...item,
          instanceId: `booked-${item.id}`,
          appointmentId: visitAppointment.id,
          parentServiceId: null,
        })),
      ),
  );
  // Full active service menu used when staff needs to add something
  const [availableServices, setAvailableServices] = useState<
    AvailableService[]
  >([]);
  // Full active add-on menu used during checkout
  const [availableAddons, setAvailableAddons] = useState<AvailableAddon[]>([]);
  // Stores the valid service/add-on combinations from the database
  const [serviceAddonRelations, setServiceAddonRelations] = useState<
    ServiceAddonRelation[]
  >([]);
  // Staff can enter a fixed COP discount or a percentage.
  const [discountMode, setDiscountMode] = useState<"FIXED" | "PERCENT">(
    initialDraft?.discountMode ?? "FIXED",
  );

  const [discountInput, setDiscountInput] = useState<number | "">(
    initialDraft?.discountInput ?? 0,
  );

  const [loyaltyPreview, setLoyaltyPreview] =
    useState<CheckoutLoyaltyPreview | null>(null);
  const [removalClaims, setRemovalClaims] = useState<RemovalDraftClaim[]>(initialDraft?.removalClaims ?? []);
  const removalPolicyEnabled = removalPolicyActive(getTeffToday(), process.env.NEXT_PUBLIC_TEFF_CATALOG_TEST === "true");
  const verifiedRemovalMember = loyaltyPreview?.available === true && loyaltyPreview.programStatus === "ACTIVE";
  const removalLines: RemovalLine[] = [
    ...selectedServices.map((item) => ({
      key: "service:" + item.service.id,
      id: item.service.id,
      nameEs: item.service.nameEs,
      type: "SERVICE" as const,
      price: item.bookedPrice,
    })),
    ...selectedAddons.map((item) => ({
      key: "addon:" + item.instanceId,
      id: item.addon.id,
      nameEs: item.addon.nameEs,
      type: "ADDON" as const,
      price: item.bookedPrice,
      parentServiceId: item.parentServiceId,
    })),
  ];
  const paidRemovalServices = selectedServices.map((item) => ({
    id: item.service.id, nameEs: item.service.nameEs, price: item.bookedPrice,
  }));
  const activeRemovalClaims: RemovalClaim[] = removalClaims
    .filter((claim) => removalLines.some((line) => line.key === claim.lineKey && line.price === 0))
    .map(({ lineKey, parentServiceId, origin }) => ({ lineKey, parentServiceId, origin }));

  function changeRemovalClaim(line: RemovalLine, claim: RemovalClaim | null) {
    const existing = removalClaims.find((item) => item.lineKey === line.key);
    const menuPrice = line.type === "SERVICE"
      ? availableServices.find((item) => item.id === line.id)?.price
      : availableAddons.find((item) => item.id === line.id)?.price;
    const originalPrice = line.price > 0 ? line.price : existing?.originalPrice || menuPrice || 0;
    if (!originalPrice) return;
    const price = claim ? 0 : originalPrice;
    if (line.type === "SERVICE") {
      setSelectedServices((items) => items.map((item) => item.service.id === line.id
        ? { ...item, bookedPrice: price } : item));
    } else {
      setSelectedAddons((items) => items.map((item) => "addon:" + item.instanceId === line.key
        ? { ...item, bookedPrice: price } : item));
    }
    setRemovalClaims((items) => [
      ...items.filter((item) => item.lineKey !== line.key),
      ...(claim ? [{ ...claim, originalPrice }] : []),
    ]);
  }

  const rewardToRestore = useRef(initialDraft?.rewardId ?? null);
  const [loyaltyLoading, setLoyaltyLoading] = useState(false);

  const [loyaltyError, setLoyaltyError] = useState("");

  const [loyaltyRefresh, setLoyaltyRefresh] = useState(0);

  const [appliedRewardId, setAppliedRewardId] = useState<number | null>(null);
  // Stores how much was paid using each payment method
  const [payments, setPayments] = useState<Record<PaymentMethod, number>>(
    initialDraft?.payments ?? {
      CASH: 0,
      BOLD: 0,
      TRANSFER: 0,
    },
  );
  const [paymentMode, setPaymentMode] = useState<
    PaymentMethod | "MIXED" | null
  >(initialDraft?.paymentMode ?? null);

  type TechnicianTip = {
    amount: number;
    paymentMethod: PaymentMethod;
  };

  // Each technician working on the visit can receive their own tip.
  const [tipsByEmployee, setTipsByEmployee] = useState<
    Record<number, TechnicianTip>
  >(() => {
    if (initialDraft) return initialDraft.tipsByEmployee;
    const initialTips: Record<number, TechnicianTip> = {};

    for (const visitAppointment of visitAppointments) {
      if (!initialTips[visitAppointment.employeeId]) {
        initialTips[visitAppointment.employeeId] = {
          amount: 0,
          paymentMethod: "CASH",
        };
      }
    }

    return initialTips;
  });
  // Prevents duplicate checkout submissions while the sale is saving
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [showExitConfirmation, setShowExitConfirmation] = useState(false);

  const allowCheckoutExitRef = useRef(false);

  const [hasManualAddonAssignmentChanges, setHasManualAddonAssignmentChanges] =
    useState(false);

  const exitButtonRef = useRef<HTMLButtonElement>(null);
  // Displays a checkout error without losing the entered information
  const [checkoutError, setCheckoutError] = useState("");
  // Stores the completed sale so the checkout cannot be submitted again
  const [completedSale, setCompletedSale] = useState<CompletedSale | null>(
    null,
  );

  // Preserve the original financial state for exit protection.
  const [originalCheckoutSnapshot] = useState(() =>
    JSON.stringify({
      services: selectedServices.map((item) => ({
        serviceId: item.service.id,
        appointmentId: item.appointmentId,
        employeeId: item.employeeId,
        price: item.bookedPrice,
      })),
      addons: selectedAddons.map((item) => ({
        instanceId: item.instanceId,
        addonId: item.addon.id,
        price: item.bookedPrice,
      })),
    }),
  );

  // Ignore automatic menu loading and add-on association.
  const currentCheckoutSnapshot = JSON.stringify({
    services: selectedServices.map((item) => ({
      serviceId: item.service.id,
      appointmentId: item.appointmentId,
      employeeId: item.employeeId,
      price: item.bookedPrice,
    })),
    addons: selectedAddons.map((item) => ({
      instanceId: item.instanceId,
      addonId: item.addon.id,
      price: item.bookedPrice,
    })),
  });

  const editSnapshot = initialDraft
    ? JSON.stringify({
        selectedServices,
        selectedAddons,
        discountMode,
        discountInput,
        payments,
        paymentMode,
        tipsByEmployee,
        gelComboOriginalPrices,
        removalClaims,
      })
    : null;
  const [savedEditSnapshot] = useState(editSnapshot);
  const hasUnsavedChanges = initialDraft
    ? editSnapshot !== savedEditSnapshot ||
      (initialDraft.rewardId !== appliedRewardId && !!loyaltyPreview)
    : completedSale === null &&
      (currentCheckoutSnapshot !== originalCheckoutSnapshot ||
        hasManualAddonAssignmentChanges ||
        Number(discountInput) > 0 ||
        appliedRewardId !== null ||
        gelComboOriginalPrices !== null ||
        activeRemovalClaims.length > 0 ||
        Object.values(payments).some((amount) => amount > 0) ||
        Object.values(tipsByEmployee).some((tip) => tip.amount > 0));

  // Protect unsaved checkout data during refresh or browser closure.
  useEffect(() => {
    if (!hasUnsavedChanges && !isSubmitting) {
      return;
    }

    function handleBeforeUnload(event: BeforeUnloadEvent) {
      // Avoid a second warning after staff explicitly confirms departure.
      if (allowCheckoutExitRef.current) {
        return;
      }

      event.preventDefault();
      event.returnValue = "";
    }

    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [hasUnsavedChanges, isSubmitting]);

  // Calculate the value of the services still selected for checkout
  const servicesTotal = selectedServices.reduce(
    (total, item) => total + item.bookedPrice,
    0,
  );

  // Keep unresolved add-ons visible until their association is confirmed.
  const unresolvedAddons = selectedAddons.filter(
    (item) => item.parentServiceId === null,
  );

  // Calculate the value of the add-ons still selected for checkout
  const addonsTotal = selectedAddons.reduce(
    (total, item) => total + item.bookedPrice,
    0,
  );

  // This is the current amount we expect to charge the customer
  const checkoutSubtotal = servicesTotal + addonsTotal;

  // Never allow a discount to make the final total negative
  const validDiscountInput =
    discountInput === "" || !Number.isFinite(discountInput)
      ? 0
      : Math.max(0, discountInput);

  const discount =
    discountMode === "PERCENT"
      ? Math.round((checkoutSubtotal * Math.min(validDiscountInput, 100)) / 100)
      : Math.round(Math.min(validDiscountInput, checkoutSubtotal));

  const currentLoyaltyPreview =
    loyaltyCheckoutEnabled &&
    loyaltyPreview?.available === true &&
    loyaltyPreview.subtotal === checkoutSubtotal &&
    loyaltyPreview.regularDiscountTotal === discount
      ? loyaltyPreview
      : null;

  const activeLoyaltyReward =
    !loyaltyLoading &&
    !loyaltyError &&
    discount === 0 &&
    currentLoyaltyPreview?.reward?.rewardId === appliedRewardId
      ? (currentLoyaltyPreview?.reward ?? null)
      : null;

  const loyaltyDiscount = activeLoyaltyReward?.discountAmount ?? 0;

  const finalTotal = Math.max(checkoutSubtotal - discount - loyaltyDiscount, 0);

  const [initialSubtotal] = useState(checkoutSubtotal);
  // Refresh the server preview when checkout prices change.
  // Never retain an applied reward across financial changes.

  useEffect(() => {
    if (!loyaltyCheckoutEnabled || completedSale || isSubmitting) {
      return;
    }

    const controller = new AbortController();

    // Only restore the original selection after a fresh, matching preview.
    if (initialSubtotal !== checkoutSubtotal || discount || loyaltyRefresh) {
      rewardToRestore.current = null;
    }
    setAppliedRewardId(null);
    setLoyaltyPreview(null);
    setLoyaltyLoading(true);
    setLoyaltyError("");

    const timer = setTimeout(async () => {
      try {
        const response = await fetch("/api/loyalty/checkout-preview", {
          method: "POST",

          headers: {
            "Content-Type": "application/json",
          },

          body: JSON.stringify({
            appointmentId,
            subtotal: checkoutSubtotal,
            regularDiscountTotal: discount,
          }),

          signal: controller.signal,
        });

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "No se pudo consultar TEFF Rewards.");
        }

        if (!controller.signal.aborted) {
          setLoyaltyPreview(data);
          if (rewardToRestore.current !== null) {
            if (
              data.available &&
              data.reward?.rewardId === rewardToRestore.current &&
              data.subtotal === checkoutSubtotal &&
              data.regularDiscountTotal === discount
            ) {
              setAppliedRewardId(rewardToRestore.current);
            } else {
              setCheckoutError(
                "La recompensa cambió. Revisa TEFF Rewards y los pagos.",
              );
            }
            rewardToRestore.current = null;
          }
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setLoyaltyError(
            error instanceof Error
              ? error.message
              : "No se pudo consultar TEFF Rewards.",
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoyaltyLoading(false);
        }
      }
    }, 400);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    loyaltyCheckoutEnabled,
    appointmentId,
    initialSubtotal,
    checkoutSubtotal,
    discount,
    loyaltyRefresh,
    completedSale,
    isSubmitting,
  ]);

  // Cash tips go directly to technicians.
  // Electronic tips are collected by TEFF and must be included in checkout.
  const electronicTip = Object.values(tipsByEmployee).reduce(
    (total, tip) => (tip.paymentMethod === "CASH" ? total : total + tip.amount),
    0,
  );

  // Total tips across every technician working on this visit.
  const totalTips = Object.values(tipsByEmployee).reduce(
    (total, tip) => total + tip.amount,
    0,
  );

  // Total amount TEFF must actually collect
  const amountDue = finalTotal + electronicTip;

  // Allocate the full balance when a single payment method is selected.
  function selectPaymentMode(mode: PaymentMethod | "MIXED") {
    if (isSubmitting) return;

    setPaymentMode(mode);

    if (mode === "MIXED") {
      return;
    }

    setPayments({
      CASH: mode === "CASH" ? amountDue : 0,
      BOLD: mode === "BOLD" ? amountDue : 0,
      TRANSFER: mode === "TRANSFER" ? amountDue : 0,
    });
  }

  // Validate manually allocated mixed payments.
  function updateMixedPayment(method: PaymentMethod, amount: number) {
    if (isSubmitting || !Number.isSafeInteger(amount) || amount < 0) {
      return;
    }

    setPayments((current) => ({
      ...current,
      [method]: amount,
    }));
  }

  // payments.BOLD represents the sale/tip amount allocated to Bold
  // before the customer-paid processing fee.
  const boldBase = payments.BOLD;

  // The group review calculates the fee on the combined Bold amount.
  const boldProcessingFee = onStageVisit
    ? 0
    : calculateBoldProcessingFee(boldBase);

  // Actual amount charged to the customer's card.
  const boldCustomerCharge = boldBase + boldProcessingFee;

  const amountPaid = Object.values(payments).reduce(
    (total, amount) => total + amount,
    0,
  );

  const remainingBalance = Math.max(amountDue - amountPaid, 0);
  const overpayment = Math.max(amountPaid - amountDue, 0);

  // Verify that every service has an eligible technician.
  const hasInvalidTechnicianAssignments =
    attributedCheckoutEnabled &&
    selectedServices.some(
      (service) =>
        !qualifiedTechnicians.some(
          (technician) =>
            technician.id === service.employeeId &&
            technician.employeeServices.some(
              (qualification) => qualification.serviceId === service.service.id,
            ),
        ),
    );

  // Verify that every add-on has a compatible parent service.
  const hasInvalidAddonAssignments =
    attributedCheckoutEnabled &&
    selectedAddons.some(
      (addon) =>
        addon.parentServiceId === null ||
        !selectedServices.some(
          (service) =>
            service.service.id === addon.parentServiceId &&
            serviceAddonRelations.some(
              (relation) =>
                relation.serviceId === service.service.id &&
                relation.addonId === addon.addon.id,
            ),
        ),
    );

  // Determine which technicians are eligible to receive tips.
  const eligibleTipEmployeeIds = new Set(
    attributedCheckoutEnabled
      ? selectedServices
          .map((service) => service.employeeId)
          .filter((employeeId) => employeeId > 0)
      : visitAppointments.map((appointment) => appointment.employeeId),
  );

  // Keep tip recipients synchronized with the selected services.
  useEffect(() => {
    const eligibleIds = new Set(
      attributedCheckoutEnabled
        ? selectedServices
            .map((service) => service.employeeId)
            .filter((employeeId) => employeeId > 0)
        : visitAppointments.map((appointment) => appointment.employeeId),
    );

    setTipsByEmployee((current) => {
      const updated = { ...current };
      let changed = false;

      // Add newly assigned technicians.
      for (const employeeId of eligibleIds) {
        if (!updated[employeeId]) {
          updated[employeeId] = {
            amount: 0,
            paymentMethod: "CASH",
          };

          changed = true;
        }
      }

      // Remove obsolete recipients only when no tip was entered.
      for (const employeeIdText of Object.keys(updated)) {
        const employeeId = Number(employeeIdText);

        if (!eligibleIds.has(employeeId) && updated[employeeId].amount === 0) {
          delete updated[employeeId];
          changed = true;
        }
      }

      return changed ? updated : current;
    });
  }, [
    attributedCheckoutEnabled,
    selectedServices,
    visitAppointments,
    tipsByEmployee,
  ]);

  // Never silently discard a tip when a technician is removed.
  const hasInvalidTipAssignments = Object.entries(tipsByEmployee).some(
    ([employeeId, tip]) =>
      tip.amount > 0 && !eligibleTipEmployeeIds.has(Number(employeeId)),
  );

  // Electronic payment allocations must cover their corresponding tips.
  const tipPaymentErrors = validateTipPayments(
    Object.entries(payments).map(([paymentMethod, amount]) => ({
      paymentMethod,
      amount,
    })),
    Object.values(tipsByEmployee),
  );

  const hasInvalidTipPayments = tipPaymentErrors.length > 0;

  // Checkout requires valid assignments and exact payment.
  const canCompleteCheckout =
    selectedServices.length > 0 &&
    finalTotal > 0 &&
    !hasInvalidTechnicianAssignments &&
    !hasInvalidAddonAssignments &&
    !hasInvalidTipAssignments &&
    !hasInvalidTipPayments &&
    (!initialDraft?.rewardId ||
      !loyaltyCheckoutEnabled ||
      !!loyaltyPreview ||
      !!loyaltyError) &&
    (appliedRewardId === null || activeLoyaltyReward !== null) &&
    remainingBalance === 0 &&
    overpayment === 0;

  // Find which add-ons are valid for the services currently selected
  const allowedAddonIds = serviceAddonRelations
    .filter((relation) =>
      selectedServices.some((item) => item.service.id === relation.serviceId),
    )
    .map((relation) => relation.addonId);

  // Only show add-ons that are allowed for the selected services
  const filteredAvailableAddons = availableAddons.filter((addon) =>
    allowedAddonIds.includes(addon.id),
  );

  // Load the active service and add-on menus for checkout
  useEffect(() => {
    async function loadMenu() {
      const servicesResponse = await fetch("/api/services");
      const addonsResponse = await fetch("/api/addons");
      const relationsResponse = await fetch("/api/service-addons");

      if (!servicesResponse.ok || !addonsResponse.ok || !relationsResponse.ok) {
        console.error("No se pudieron cargar el menu del salon");
        return;
      }

      const servicesData = await servicesResponse.json();
      const addonsData = await addonsResponse.json();
      const relationsData = await relationsResponse.json();

      setAvailableServices(
        sortStaffServices(servicesData as AvailableService[]),
      );
      setAvailableAddons(addonsData);
      setServiceAddonRelations(relationsData);
    }

    loadMenu();
  }, []);

  // Resolve booked add-ons only when their original appointment
  // contains exactly one compatible selected service.
  useEffect(() => {
    if (serviceAddonRelations.length === 0) return;

    setSelectedAddons((current) => {
      let changed = false;

      const updated = current.map((addon) => {
        // Preserve explicit assignments and newly added instances.
        if (addon.parentServiceId !== null || addon.appointmentId === null) {
          return addon;
        }

        const compatibleServices = selectedServices.filter(
          (service) =>
            service.appointmentId === addon.appointmentId &&
            serviceAddonRelations.some(
              (relation) =>
                relation.serviceId === service.service.id &&
                relation.addonId === addon.addon.id,
            ),
        );

        // Never guess when multiple associations are possible.
        if (compatibleServices.length !== 1) {
          return addon;
        }

        changed = true;

        return {
          ...addon,
          parentServiceId: compatibleServices[0].service.id,
        };
      });

      return changed ? updated : current;
    });
  }, [selectedServices, serviceAddonRelations]);

  // Select a zero-value money field when staff taps/clicks it,
  // so typing replaces 0 instead of appending digits to it.
  function selectZeroValue(event: React.FocusEvent<HTMLInputElement>) {
    if (event.currentTarget.value === "0") {
      event.currentTarget.select();
    }
  }

  // Get the category styling for a service already selected at checkout.
  function getSelectedServiceCategory(serviceId: number) {
    const service = availableServices.find((item) => item.id === serviceId);

    return service ? getStaffServiceCategory(service.category) : undefined;
  }

  // Change the technician credited for one checkout service.
  function updateServiceTechnician(serviceId: number, employeeId: number) {
    setSelectedServices((current) =>
      current.map((item) =>
        item.service.id === serviceId ? { ...item, employeeId } : item,
      ),
    );
  }

  const gelManicure = selectedServices.find(
    (item) => item.service.id === GEL_MANICURE_ID,
  );

  const gelPedicure = selectedServices.find(
    (item) => item.service.id === GEL_PEDICURE_ID,
  );

  const canApplyGelCombo =
    isLegacyGelComboDate(getTeffToday()) &&
    Boolean(gelManicure && gelPedicure) && gelComboOriginalPrices === null;

  function applyGelCombo() {
    if (!isLegacyGelComboDate(getTeffToday()) ||
        !gelManicure || !gelPedicure || gelComboOriginalPrices !== null) {
      return;
    }

    const updated = calculateGelComboPrices(
      selectedServices.map((item) => ({
        serviceId: item.service.id,
        price: item.bookedPrice,
      })),
    );

    if (!updated) {
      setCheckoutError("No se pudo aplicar la promoción.");
      return;
    }

    setGelComboOriginalPrices({
      manicure: gelManicure.bookedPrice,
      pedicure: gelPedicure.bookedPrice,
    });

    const promoPrices = new Map(
      updated.map((item) => [item.serviceId, item.price]),
    );

    setSelectedServices((current) =>
      current.map((item) => ({
        ...item,
        bookedPrice: promoPrices.get(item.service.id) ?? item.bookedPrice,
      })),
    );

    setCheckoutError("");
  }

  function removeGelCombo() {
    if (!gelComboOriginalPrices) return;

    setSelectedServices((current) =>
      current.map((item) => {
        if (item.service.id === GEL_MANICURE_ID) {
          return { ...item, bookedPrice: gelComboOriginalPrices.manicure };
        }

        if (item.service.id === GEL_PEDICURE_ID) {
          return { ...item, bookedPrice: gelComboOriginalPrices.pedicure };
        }

        return item;
      }),
    );

    setGelComboOriginalPrices(null);
  }

  // Add a service using a qualified technician when attribution is enabled.
  function addService(service: AvailableService) {
    // A re-added service still belongs to its original appointment.
    const matches = visitAppointments.filter((visit) =>
      visit.appointmentServices.some((item) => item.service.id === service.id),
    );

    if (matches.length > 1) {
      setCheckoutError(
        `El servicio ${service.nameEs} aparece en varias citas. Revisa la reserva antes de cobrar.`,
      );
      return;
    }

    const originalVisit = matches[0];
    const originalService = originalVisit?.appointmentServices.find(
      (item) => item.service.id === service.id,
    );

    const originalEmployeeId =
      originalVisit?.employeeId ??
      visitAppointments.find((item) => item.id === appointmentId)?.employeeId;

    if (originalEmployeeId === undefined) {
      setCheckoutError("No se pudo identificar la técnica de la cita.");
      return;
    }

    let employeeId = originalEmployeeId;

    if (attributedCheckoutEnabled) {
      const eligibleTechnicians = qualifiedTechnicians.filter((technician) =>
        technician.employeeServices.some(
          (qualification) => qualification.serviceId === service.id,
        ),
      );

      if (eligibleTechnicians.length === 0) {
        setCheckoutError(
          "No hay técnicas habilitadas para realizar este servicio.",
        );
        return;
      }

      const originalIsQualified = eligibleTechnicians.some(
        (technician) => technician.id === originalEmployeeId,
      );

      if (originalIsQualified) {
        employeeId = originalEmployeeId;
      } else if (eligibleTechnicians.length === 1) {
        employeeId = eligibleTechnicians[0].id;
      } else {
        // Require an explicit selection instead of guessing.
        employeeId = 0;
      }
    } else if (
      !originalVisit &&
      new Set(visitAppointments.map((item) => item.employeeId)).size > 1
    ) {
      setCheckoutError(
        "No se pueden agregar servicios nuevos a una cita con varias técnicas sin asignación individual.",
      );
      return;
    }

    setSelectedServices((current) => {
      if (current.some((item) => item.service.id === service.id)) {
        return current;
      }

      return [
        ...current,
        {
          appointmentId: originalVisit?.id ?? null,
          employeeId,
          bookedPrice: originalService?.bookedPrice ?? service.price,
          service: {
            id: service.id,
            nameEs: service.nameEs,
          },
        },
      ];
    });

    setCheckoutError("");
    setRecentlyAddedServiceId(service.id);
  }

  useEffect(() => {
    if (recentlyAddedServiceId === null) return;

    const element = selectedServiceRefs.current[recentlyAddedServiceId];

    element?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }, [recentlyAddedServiceId, selectedServices]);

  // Remove a service and clean up add-ons that are no longer valid
  function removeService(serviceId: number) {
    const removingComboService =
      serviceId === GEL_MANICURE_ID || serviceId === GEL_PEDICURE_ID;

    const remainingServices = selectedServices
      .filter((item) => item.service.id !== serviceId)
      .map((item) => {
        if (!removingComboService || !gelComboOriginalPrices) {
          return item;
        }

        if (item.service.id === GEL_MANICURE_ID) {
          return {
            ...item,
            bookedPrice: gelComboOriginalPrices.manicure,
          };
        }

        if (item.service.id === GEL_PEDICURE_ID) {
          return {
            ...item,
            bookedPrice: gelComboOriginalPrices.pedicure,
          };
        }

        return item;
      });

    if (removingComboService) {
      setGelComboOriginalPrices(null);
    }

    const remainingServiceIds = new Set(
      remainingServices.map((item) => item.service.id),
    );

    setSelectedServices(remainingServices);

    setSelectedAddons((current) =>
      current.filter((item) => {
        // Remove an add-on explicitly assigned to
        // a service that has just been removed.
        if (item.parentServiceId !== null) {
          return remainingServiceIds.has(item.parentServiceId);
        }

        // Unassigned add-ons may remain only if
        // a compatible service is still selected.
        return serviceAddonRelations.some(
          (relation) =>
            relation.addonId === item.addon.id &&
            remainingServiceIds.has(relation.serviceId),
        );
      }),
    );
  }

  // Assign an add-on to the service that performed it.
  function updateAddonParent(
    instanceId: string,
    parentServiceId: number | null,
  ) {
    if (isSubmitting) return;

    const existingAddon = selectedAddons.find(
      (item) => item.instanceId === instanceId,
    );

    if (!existingAddon || existingAddon.parentServiceId === parentServiceId) {
      return;
    }

    // Only explicit staff changes activate exit protection.
    setHasManualAddonAssignmentChanges(true);

    setSelectedAddons((current) =>
      current.map((item) =>
        item.instanceId === instanceId ? { ...item, parentServiceId } : item,
      ),
    );
  }

  // Add an independent add-on occurrence to a selected service.
  function addAddon(
    addon: AvailableAddon,
    parentServiceId: number | null = null,
  ) {
    const hasMultipleTechnicians =
      new Set(visitAppointments.map((item) => item.employeeId)).size > 1;

    // Preserve the existing legacy checkout financial protection.
    if (!attributedCheckoutEnabled && hasMultipleTechnicians) {
      setCheckoutError(
        "No se pueden agregar adicionales nuevos cuando varias técnicas atendieron la cita sin asignación individual.",
      );
      return;
    }

    const parentService = selectedServices.find(
      (item) => item.service.id === parentServiceId,
    );

    // Validate compatibility before assigning an additional.
    if (
      parentServiceId !== null &&
      (!parentService ||
        !serviceAddonRelations.some(
          (relation) =>
            relation.serviceId === parentServiceId &&
            relation.addonId === addon.id,
        ))
    ) {
      setCheckoutError(
        "Este adicional no es compatible con el servicio seleccionado.",
      );
      return;
    }

    setCheckoutError("");

    const instanceId = crypto.randomUUID();

    setSelectedAddons((current) => [
      ...current,
      {
        instanceId,
        appointmentId: null,
        parentServiceId,
        bookedPrice: addon.price,
        addon: {
          id: addon.id,
          nameEs: addon.nameEs,
        },
      },
    ]);
  }

  // Adjust a service price for this checkout only.
  // This does not change the permanent salon catalog price.
  function updateServicePrice(serviceId: number, price: number) {
    if (serviceId === GEL_MANICURE_ID || serviceId === GEL_PEDICURE_ID) {
      setGelComboOriginalPrices(null);
    }

    if (!Number.isInteger(price) || price < 0) {
      return;
    }

    const editingComboService =
      serviceId === GEL_MANICURE_ID || serviceId === GEL_PEDICURE_ID;

    setSelectedServices((current) =>
      current.map((item) => {
        if (item.service.id === serviceId) {
          return { ...item, bookedPrice: price };
        }

        if (editingComboService && gelComboOriginalPrices) {
          if (item.service.id === GEL_MANICURE_ID) {
            return {
              ...item,
              bookedPrice: gelComboOriginalPrices.manicure,
            };
          }

          if (item.service.id === GEL_PEDICURE_ID) {
            return {
              ...item,
              bookedPrice: gelComboOriginalPrices.pedicure,
            };
          }
        }

        return item;
      }),
    );

    if (editingComboService) {
      setGelComboOriginalPrices(null);
    }
  }

  // Adjust an add-on price for this checkout only.
  function updateAddonPrice(instanceId: string, price: number) {
    if (!Number.isInteger(price) || price < 0) {
      return;
    }

    setSelectedAddons((current) =>
      current.map((item) =>
        item.instanceId === instanceId ? { ...item, bookedPrice: price } : item,
      ),
    );
  }

  function closeExitConfirmation() {
    setShowExitConfirmation(false);
    exitButtonRef.current?.focus();
  }

  // Protect checkout changes before returning to the appointment list.
  function requestCheckoutExit() {
    if (isSubmitting) return;

    if (hasUnsavedChanges) {
      setShowExitConfirmation(true);
      return;
    }

    leaveCheckout();
  }

  function leaveCheckout() {
    if (isSubmitting) return;

    allowCheckoutExitRef.current = true;
    if (onExitGroupVisit) {
      onExitGroupVisit();
      return;
    }
    window.location.assign("/staff");
  }

  // Send the verified checkout information to the server
  async function handleCompleteCheckout() {
    if (!canCompleteCheckout || isSubmitting) {
      return;
    }
    if (gelComboOriginalPrices && !isLegacyGelComboDate(getTeffToday())) {
      setCheckoutError("La promoción Manos y Pies terminó. Quita la promoción antes de finalizar.");
      return;
    }
    if (removalPolicyEnabled) {
      const error = removalPolicyError(removalLines, paidRemovalServices, activeRemovalClaims, verifiedRemovalMember);
      if (error) {
        setCheckoutError(error);
        return;
      }
    }
    // Verify technician eligibility before attributed checkout.
    // The backend independently validates these assignments.
    if (attributedCheckoutEnabled) {
      const hasInvalidTechnician = selectedServices.some(
        (service) =>
          !qualifiedTechnicians.some(
            (technician) =>
              technician.id === service.employeeId &&
              technician.employeeServices.some(
                (qualification) =>
                  qualification.serviceId === service.service.id,
              ),
          ),
      );

      if (hasInvalidTechnician) {
        setCheckoutError(
          "Una o más técnicas no están habilitadas para los servicios seleccionados. Revisa las asignaciones antes de cobrar.",
        );
        return;
      }
    }
    // Ensure each add-on belongs to a selected, compatible service.
    const hasInvalidAddonParent = selectedAddons.some((addon) => {
      const parent = selectedServices.find(
        (service) => service.service.id === addon.parentServiceId,
      );

      return (
        !parent ||
        !serviceAddonRelations.some(
          (relation) =>
            relation.serviceId === parent.service.id &&
            relation.addonId === addon.addon.id,
        )
      );
    });

    if (attributedCheckoutEnabled && hasInvalidAddonParent) {
      setCheckoutError(
        "Selecciona un servicio asociado válido para cada adicional.",
      );
      return;
    }

    setIsSubmitting(true);
    setCheckoutError("");

    try {
      // Convert our payment object into database payment records
      const paymentsToSubmit = (
        Object.entries(payments) as [PaymentMethod, number][]
      )
        .filter(([, amount]) => amount > 0)
        .map(([paymentMethod, amount]) => ({
          paymentMethod,
          amount,
        }));

      // Attribute each service to its selected technician.
      const serviceAssignments = selectedServices.map((item) => ({
        serviceId: item.service.id,
        appointmentId: item.appointmentId,
        employeeId: item.employeeId,
        price: item.bookedPrice,
      }));

      // Add-ons inherit the technician of their parent service.
      const addonAssignments = selectedAddons.map((item) => ({
        instanceId: item.instanceId,
        addonId: item.addon.id,
        serviceIndex: selectedServices.findIndex(
          (service) => service.service.id === item.parentServiceId,
        ),
        price: item.bookedPrice,
      }));

      const payload: CheckoutPayload = {
        appointmentId,
        // Send attribution only when the new checkout mode is enabled.
        ...(attributedCheckoutEnabled
          ? {
              serviceAssignments,
              addonAssignments,
            }
          : {}),

        // Every appointment block belonging to this customer visit
        appointmentIds: visitAppointments.map(
          (visitAppointment) => visitAppointment.id,
        ),

        serviceIds: selectedServices.map((item) => item.service.id),

        addonIds: selectedAddons.map((item) => item.addon.id),

        servicePrices: selectedServices.map((item) => ({
          serviceId: item.service.id,
          price: item.bookedPrice,
        })),

        addonPrices: selectedAddons.map((item) => ({
          instanceId: item.instanceId,
          addonId: item.addon.id,
          price: item.bookedPrice,
        })),

        discountTotal: discount,
        ...(removalPolicyEnabled ? { complimentaryRemovalClaims: activeRemovalClaims } : {}),

        ...(activeLoyaltyReward
          ? {
              loyaltyRewardId: activeLoyaltyReward.rewardId,
            }
          : {}),

        payments: paymentsToSubmit,

        // Send tip details separately from service revenue
        tips: Object.entries(tipsByEmployee)
          .filter(([, tip]) => tip.amount > 0)
          .map(([employeeId, tip]) => ({
            employeeId: Number(employeeId),
            amount: tip.amount,
            paymentMethod: tip.paymentMethod,
          })),
      };

      // Group checkout collects visits before submitting a single payment.
      if (onStageVisit) {
        onStageVisit(payload, {
          services: selectedServices,
          addons: selectedAddons,
          discountMode,
          discountInput,
          gelComboOriginalPrices,
          payments,
          paymentMode,
          tipsByEmployee,
          rewardId: payload.loyaltyRewardId ?? null,
          removalClaims,
        });
        return;
      }

      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "No se pudo finalizar la venta");
      }

      // Save the successful result and switch to the confirmation screen
      setCompletedSale(data);
    } catch (error) {
      setCheckoutError(
        error instanceof Error
          ? error.message
          : "No se pudo finalizar la venta",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  // Once checkout succeeds, replace the editor with a confirmation screen
  if (completedSale) {
    return (
      <div className="mt-6 rounded-xl border border-neutral-200 p-6 text-center">
        <p className="text-2xl font-bold text-black">Venta Registrada ✅</p>

        <p className="mt-2 text-sm text-neutral-500">
          La venta fue guardada correctamente.
        </p>
        <div className="mt-6 rounded-xl bg-neutral-100 p-4">
          <p className="text-sm text-neutral-500">
            Venta #{completedSale.saleId}
          </p>

          <p className="mt-1 text-2xl font-bold text-black">
            ${completedSale.finalTotal.toLocaleString("es-CO")}
          </p>
        </div>

        {completedSale.loyalty && (
          <div className="mt-4 space-y-2 rounded-xl border border-[#D6DDCF] bg-[#F0F4EE] p-4 text-[#254F3B]">
            <p className="font-semibold">TEFF Rewards</p>

            {completedSale.loyalty.redeemedRewardId !== null && (
              <p className="text-sm">✓ Recompensa redimida correctamente.</p>
            )}

            {completedSale.loyalty.stampAwarded && (
              <p className="text-sm font-medium">✓ Nuevo sello acumulado.</p>
            )}

            {completedSale.loyalty.issuedRewardCount > 0 && (
              <p className="text-sm font-semibold">
                ¡Nueva recompensa desbloqueada! 🎁
              </p>
            )}

            {!completedSale.loyalty.stampAwarded &&
              completedSale.loyalty.redeemedRewardId === null &&
              completedSale.loyalty.issuedRewardCount === 0 && (
                <p className="text-sm">
                  No se generaron nuevos beneficios en esta compra.
                </p>
              )}
          </div>
        )}

        {/* Keep navigation available after a successful checkout. */}
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <Link
            href="/staff"
            className="rounded-xl bg-black px-5 py-3 text-sm font-semibold text-white hover:bg-neutral-800"
          >
            ← Volver a Citas
          </Link>

          <Link
            href="/receptionist"
            className="rounded-xl border border-neutral-300 bg-white px-5 py-3 text-sm font-semibold text-black hover:bg-neutral-100"
          >
            Ir a Recepción
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-5 grid min-w-0 grid-cols-1 items-start gap-5 pb-44 lg:grid-cols-[minmax(0,1fr)_340px] lg:pb-0 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm sm:p-5">
        <button
          ref={exitButtonRef}
          type="button"
          onClick={requestCheckoutExit}
          disabled={isSubmitting}
          className="mb-4 inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-neutral-600 hover:text-[#1F5A43] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {onExitGroupVisit ? "← Volver al grupo" : "← Volver a las citas"}
        </button>
        <h2 className="text-lg font-bold text-black">Servicios realizados</h2>

        <p className="mt-1 text-sm text-neutral-500">
          Revisa los servicios realizados, sus adicionales y las técnicas
          responsables antes de registrar el pago.
        </p>

        <div className="mt-4 space-y-4">
          {/* Show the services currently attached to the appointment */}
          <div>
            <div className="mt-3 space-y-2">
              {selectedServices.map((item) => {
                const catalogService = availableServices.find(
                  (service) => service.id === item.service.id,
                );

                const eligibleTechnicians = qualifiedTechnicians.filter(
                  (technician) =>
                    technician.employeeServices.some(
                      (qualification) =>
                        qualification.serviceId === item.service.id,
                    ),
                );

                const employeeName =
                  qualifiedTechnicians.find(
                    (technician) => technician.id === item.employeeId,
                  )?.name ??
                  visitAppointments.find(
                    (appointment) => appointment.employeeId === item.employeeId,
                  )?.employee.name;

                return (
                  <div
                    key={item.service.id}
                    ref={(element) => {
                      selectedServiceRefs.current[item.service.id] = element;
                    }}
                  >
                    <CheckoutServiceCard
                      serviceName={item.service.nameEs}
                      category={catalogService?.category}
                      price={item.bookedPrice}
                      employeeId={item.employeeId}
                      employeeName={employeeName}
                      eligibleTechnicians={eligibleTechnicians}
                      attributedCheckoutEnabled={attributedCheckoutEnabled}
                      recentlyAdded={recentlyAddedServiceId === item.service.id}
                      disabled={isSubmitting}
                      onPriceChange={(price) =>
                        updateServicePrice(item.service.id, price)
                      }
                      onEmployeeChange={(employeeId) =>
                        updateServiceTechnician(item.service.id, employeeId)
                      }
                      onRemove={() => removeService(item.service.id)}
                    >
                      <CheckoutAddonControls
                        serviceName={item.service.nameEs}
                        servicePrice={item.bookedPrice}
                        addons={selectedAddons.filter(
                          (addon) => addon.parentServiceId === item.service.id,
                        )}
                        availableAddons={availableAddons.filter((addon) =>
                          serviceAddonRelations.some(
                            (relation) =>
                              relation.serviceId === item.service.id &&
                              relation.addonId === addon.id,
                          ),
                        )}
                        disabled={isSubmitting}
                        canAdd={
                          attributedCheckoutEnabled ||
                          new Set(
                            visitAppointments.map(
                              (appointment) => appointment.employeeId,
                            ),
                          ).size === 1
                        }
                        onAdd={(addon) => addAddon(addon, item.service.id)}
                        onRemove={(instanceId) =>
                          setSelectedAddons((current) =>
                            current.filter(
                              (addon) => addon.instanceId !== instanceId,
                            ),
                          )
                        }
                        onPriceChange={updateAddonPrice}
                      />
                    </CheckoutServiceCard>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Require explicit assignment when add-on ownership is unclear. */}
          <div
            className={
              unresolvedAddons.length > 0
                ? "mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4"
                : "hidden"
            }
          >
            <p className="text-sm font-semibold text-black">
              Adicionales pendientes de asignar
            </p>

            <p className="mt-1 text-xs text-neutral-600">
              Revisa estos adicionales y selecciona el servicio correspondiente.
            </p>

            {unresolvedAddons.length > 0 && (
              <div className="mt-3 space-y-2">
                {unresolvedAddons.map((item) => (
                  <div
                    key={item.instanceId}
                    className="flex flex-col gap-3 rounded-lg bg-white p-4"
                  >
                    <span className="min-w-0 break-words text-sm font-semibold text-neutral-800">
                      {item.addon.nameEs}
                    </span>

                    <div className="grid w-full min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                      {attributedCheckoutEnabled && (
                        <label className="flex min-w-0 flex-col gap-1">
                          <span className="text-xs text-neutral-500">
                            Servicio asociado
                          </span>

                          <select
                            value={item.parentServiceId ?? ""}
                            onChange={(event) =>
                              updateAddonParent(
                                item.instanceId,
                                event.target.value === ""
                                  ? null
                                  : Number(event.target.value),
                              )
                            }
                            className="w-full min-w-0 max-w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-black"
                            aria-label={`Servicio asociado a ${item.addon.nameEs}`}
                          >
                            <option value="">Seleccionar servicio</option>

                            {selectedServices
                              .filter((service) =>
                                serviceAddonRelations.some(
                                  (relation) =>
                                    relation.serviceId === service.service.id &&
                                    relation.addonId === item.addon.id,
                                ),
                              )
                              .map((service) => (
                                <option
                                  key={`${service.appointmentId ?? "new"}-${service.service.id}`}
                                  value={service.service.id}
                                >
                                  {service.service.nameEs}
                                </option>
                              ))}
                          </select>
                        </label>
                      )}
                      <label className="flex min-w-0 flex-col gap-1">
                        <span className="text-xs text-neutral-500">$</span>

                        <input
                          type="number"
                          min="0"
                          step="1000"
                          onFocus={selectZeroValue}
                          value={item.bookedPrice}
                          onChange={(event) =>
                            updateAddonPrice(
                              item.instanceId,
                              Number(event.target.value),
                            )
                          }
                          className="w-full min-w-0 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-right text-sm font-semibold text-black"
                          aria-label={`Precio de ${item.addon.nameEs}`}
                        />
                      </label>

                      <button
                        type="button"
                        onClick={() =>
                          setSelectedAddons((current) =>
                            current.filter(
                              (addonItem) =>
                                addonItem.instanceId !== item.instanceId,
                            ),
                          )
                        }
                        className="text-xs font-semibold text-red-600"
                      >
                        Quitar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Add services before considering promotions. */}
          <StaffServicePicker
            services={availableServices}
            selectedServiceIds={selectedServices.map((item) => item.service.id)}
            onSelect={addService}
            disabled={isSubmitting}
          />

          {/* Display the promotion only when applicable or already applied. */}
          {(canApplyGelCombo || gelComboOriginalPrices !== null) && (
            <div className="rounded-xl border border-[#D6DDCF] bg-[#F0F4EE] p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[#254F3B]">
                    {gelComboOriginalPrices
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
                  className="mt-3 min-h-11 w-full rounded-lg bg-[#1F5A43] px-4 text-sm font-semibold text-white hover:bg-[#174632] disabled:opacity-50"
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
        </div>

        {removalPolicyEnabled && (
          <ComplimentaryRemovalControls
            lines={removalLines}
            services={paidRemovalServices}
            claims={removalClaims}
            verifiedMember={verifiedRemovalMember}
            disabled={isSubmitting || loyaltyLoading}
            onChange={changeRemovalClaim}
          />
        )}

        {/* Optional manual discount. */}
        <details className="mt-4 rounded-xl border border-neutral-200 bg-white">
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
              <button
                type="button"
                disabled={isSubmitting}
                aria-pressed={discountMode === "FIXED"}
                onClick={() => {
                  if (discountMode !== "FIXED") {
                    setDiscountMode("FIXED");
                    setDiscountInput(0);
                  }
                }}
                className={`min-h-11 rounded-lg px-3 text-sm font-semibold ${
                  discountMode === "FIXED"
                    ? "bg-[#1F5A43] text-white"
                    : "border border-neutral-300 bg-white text-black"
                } disabled:opacity-50`}
              >
                Valor fijo ($)
              </button>

              <button
                type="button"
                disabled={isSubmitting}
                aria-pressed={discountMode === "PERCENT"}
                onClick={() => {
                  if (discountMode !== "PERCENT") {
                    setDiscountMode("PERCENT");
                    setDiscountInput(0);
                  }
                }}
                className={`min-h-11 rounded-lg px-3 text-sm font-semibold ${
                  discountMode === "PERCENT"
                    ? "bg-[#1F5A43] text-white"
                    : "border border-neutral-300 bg-white text-black"
                } disabled:opacity-50`}
              >
                Porcentaje (%)
              </button>
            </div>

            <div>
              <label
                htmlFor="discount"
                className="block text-xs font-medium text-neutral-500"
              >
                {discountMode === "FIXED"
                  ? "Valor del descuento (COP)"
                  : "Porcentaje del descuento (%)"}
              </label>

              <input
                id="discount"
                type="number"
                inputMode="decimal"
                min="0"
                max={discountMode === "PERCENT" ? 100 : checkoutSubtotal}
                step={discountMode === "PERCENT" ? "0.01" : "1"}
                disabled={isSubmitting}
                onFocus={selectZeroValue}
                value={discountInput}
                onChange={(event) => {
                  const raw = event.target.value;

                  if (raw === "") {
                    setDiscountInput("");
                    return;
                  }

                  const value = Number(raw);

                  if (Number.isFinite(value)) {
                    setDiscountInput(
                      Math.max(
                        0,
                        Math.min(
                          value,
                          discountMode === "PERCENT" ? 100 : checkoutSubtotal,
                        ),
                      ),
                    );
                  }
                }}
                className="mt-2 min-h-12 w-full rounded-lg border border-neutral-300 px-4 text-base text-black"
              />
            </div>

            {discount > 0 && (
              <div className="flex items-center justify-between gap-3 rounded-lg bg-green-50 p-3">
                <div>
                  <p className="text-xs text-neutral-600">Descuento aplicado</p>

                  <p className="font-bold text-[#1F5A43]">
                    -${discount.toLocaleString("es-CO")}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setDiscountInput(0)}
                  className="min-h-11 rounded-lg px-3 text-sm font-semibold text-red-700 hover:bg-white disabled:opacity-50"
                >
                  Quitar
                </button>
              </div>
            )}
          </div>
        </details>

        {loyaltyCheckoutEnabled && (
          <LoyaltyCheckoutPanel
            preview={
              loyaltyPreview?.available === false
                ? loyaltyPreview
                : currentLoyaltyPreview
            }
            loading={loyaltyLoading}
            error={loyaltyError}
            applied={activeLoyaltyReward !== null}
            disabled={isSubmitting}
            onApply={() => {
              if (currentLoyaltyPreview?.reward && discount === 0) {
                setAppliedRewardId(currentLoyaltyPreview.reward.rewardId);
              }
            }}
            onRemove={() => setAppliedRewardId(null)}
            onRefresh={() => setLoyaltyRefresh((current) => current + 1)}
          />
        )}

        {/* Tips are assigned directly to the technicians who worked on the visit. */}
        <details
          open={hasInvalidTipAssignments || undefined}
          className="mt-4 rounded-xl border border-neutral-200 bg-white"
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
            {Object.entries(tipsByEmployee).map(([employeeIdText, tip]) => {
              const employeeId = Number(employeeIdText);

              // Include newly assigned checkout technicians.
              const employeeName =
                qualifiedTechnicians.find(
                  (technician) => technician.id === employeeId,
                )?.name ??
                visitAppointments.find(
                  (appointment) => appointment.employeeId === employeeId,
                )?.employee.name ??
                `Técnica #${employeeId}`;

              const isEligible = eligibleTipEmployeeIds.has(employeeId);

              return (
                <div
                  key={employeeId}
                  className={`rounded-xl border p-3 ${
                    isEligible
                      ? "border-neutral-200 bg-white"
                      : "border-amber-300 bg-amber-50"
                  }`}
                >
                  <p className="break-words font-semibold text-black">
                    {employeeName}
                  </p>

                  {!isEligible && (
                    <p className="mt-2 text-xs text-amber-800">
                      Esta técnica ya no participa en la venta. Revisa la
                      propina antes de finalizar.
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
                            isSubmitting ||
                            !Number.isSafeInteger(amount) ||
                            amount < 0
                          ) {
                            return;
                          }

                          setTipsByEmployee((current) => ({
                            ...current,
                            [employeeId]: {
                              ...current[employeeId],
                              amount,
                            },
                          }));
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
                        onChange={(event) => {
                          const paymentMethod = event.target
                            .value as PaymentMethod;

                          setTipsByEmployee((current) => ({
                            ...current,
                            [employeeId]: {
                              ...current[employeeId],
                              paymentMethod,
                            },
                          }));
                        }}
                        className="min-h-12 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm text-black"
                      >
                        <option value="CASH">Efectivo</option>
                        <option value="BOLD">Bold / Tarjeta</option>
                        <option value="TRANSFER">Transferencia</option>
                      </select>
                    </div>
                  </div>

                  {tip.amount > 0 && (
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
                          !window.confirm(
                            "¿Deseas quitar esta propina de la venta? Deberás registrarla nuevamente para la técnica correspondiente.",
                          )
                        ) {
                          return;
                        }

                        setTipsByEmployee((current) => ({
                          ...current,
                          [employeeId]: {
                            ...current[employeeId],
                            amount: 0,
                          },
                        }));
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
                    Entregadas directamente
                  </span>

                  <span className="font-medium text-black">
                    ${(totalTips - electronicTip).toLocaleString("es-CO")}
                  </span>
                </div>

                <div className="flex justify-between gap-3">
                  <span className="text-neutral-600">
                    Incluidas en el cobro
                  </span>

                  <span className="font-medium text-black">
                    ${electronicTip.toLocaleString("es-CO")}
                  </span>
                </div>

                <div className="flex justify-between gap-3 border-t border-neutral-200 pt-2">
                  <span className="font-semibold text-black">
                    Total propinas
                  </span>

                  <span className="font-bold text-[#1F5A43]">
                    ${totalTips.toLocaleString("es-CO")}
                  </span>
                </div>
              </div>
            )}
          </div>
        </details>

        {loyaltyDiscount > 0 && (
          <div className="mt-4 flex items-center justify-between rounded-xl bg-[#F0F4EE] p-3 text-sm text-[#254F3B]">
            <span className="font-medium">Descuento TEFF Rewards</span>

            <span className="font-semibold">
              -${loyaltyDiscount.toLocaleString("es-CO")}
            </span>
          </div>
        )}
        {/* Shared payment controls for regular and historical sales. */}
        <div className="mt-5">
          <CheckoutPaymentControls
            paymentMode={paymentMode}
            payments={payments}
            remainingBalance={remainingBalance}
            boldProcessingFee={boldProcessingFee}
            boldCustomerCharge={boldCustomerCharge}
            showBoldCharge={!onStageVisit}
            disabled={isSubmitting}
            validationErrors={tipPaymentErrors}
            onSelectMode={selectPaymentMode}
            onUpdatePayment={updateMixedPayment}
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

      {/* Keep the financial summary visible on larger screens. */}
      <aside
        id="checkout-summary"
        className="min-w-0 scroll-mt-4 space-y-3 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto"
      >
        {(hasInvalidTechnicianAssignments ||
          hasInvalidAddonAssignments ||
          hasInvalidTipAssignments) && (
          <div
            role="alert"
            className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
          >
            <p className="font-semibold">
              Revisa la información antes de finalizar
            </p>

            {hasInvalidTechnicianAssignments && (
              <p>Selecciona una técnica habilitada para cada servicio.</p>
            )}

            {hasInvalidAddonAssignments && (
              <p>Asigna cada adicional a un servicio compatible.</p>
            )}

            {hasInvalidTipAssignments && (
              <p>
                Revisa las propinas asignadas a técnicas que ya no participan en
                esta venta.
              </p>
            )}
          </div>
        )}

        <CheckoutSummary
          servicesTotal={servicesTotal}
          addonsTotal={addonsTotal}
          subtotal={checkoutSubtotal}
          discount={discount}
          loyaltyDiscount={loyaltyDiscount}
          finalTotal={finalTotal}
          electronicTip={electronicTip}
          totalTips={totalTips}
          boldProcessingFee={boldProcessingFee}
          amountDue={amountDue}
          amountPaid={amountPaid}
          remainingBalance={remainingBalance}
          overpayment={overpayment}
          canCompleteCheckout={canCompleteCheckout}
          isSubmitting={isSubmitting}
          onComplete={handleCompleteCheckout}
          actionLabel={checkoutActionLabel}
          totalLabel={onStageVisit ? "Importe para el grupo" : undefined}
          readyLabel={
            initialDraft
              ? "✓ Listo para guardar cambios"
              : onStageVisit
                ? "✓ Listo para agregar al grupo"
                : undefined
          }
        />

        {checkoutError && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700"
          >
            {checkoutError}
          </div>
        )}
      </aside>

      {showExitConfirmation && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              closeExitConfirmation();
              return;
            }

            if (event.key !== "Tab") return;

            // Keep keyboard focus within the confirmation dialog.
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
            aria-labelledby="checkout-exit-title"
            aria-describedby="checkout-exit-description"
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-2xl">
              ⚠️
            </div>

            <h2
              id="checkout-exit-title"
              className="mt-4 text-xl font-bold text-black"
            >
              ¿Salir sin guardar?
            </h2>

            <p
              id="checkout-exit-description"
              className="mt-2 text-sm leading-relaxed text-neutral-600"
            >
              Los cambios realizados en esta venta se perderán. La cita
              permanecerá pendiente de finalizar.
            </p>

            <div className="mt-6 flex flex-col gap-3">
              <button
                type="button"
                autoFocus
                onClick={closeExitConfirmation}
                className="min-h-12 rounded-xl bg-[#1F5A43] px-4 py-3 font-semibold text-white"
              >
                Continuar editando
              </button>

              <button
                type="button"
                disabled={isSubmitting}
                onClick={leaveCheckout}
                className="min-h-12 rounded-xl border border-red-200 px-4 py-3 font-semibold text-red-700 hover:bg-red-50 disabled:opacity-40"
              >
                Salir sin guardar
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Persistent checkout controls on smaller screens. */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-neutral-200 bg-white px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-lg lg:hidden">
        <div className="mx-auto max-w-2xl space-y-2">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs text-neutral-500">
                {onStageVisit ? "Importe para el grupo" : "Total a cobrar"}
              </p>

              <p className="text-2xl font-bold tabular-nums text-[#1F5A43]">
                ${(amountDue + boldProcessingFee).toLocaleString("es-CO")}
              </p>
            </div>

            <p
              className={`text-right text-xs font-semibold ${
                canCompleteCheckout ? "text-[#1F5A43]" : "text-amber-700"
              }`}
            >
              {canCompleteCheckout
                ? "✓ Listo para finalizar"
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
            onClick={handleCompleteCheckout}
            className="min-h-12 w-full rounded-xl bg-[#1F5A43] px-4 py-3 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isSubmitting ? "Guardando venta..." : checkoutActionLabel}
          </button>

          <button
            type="button"
            onClick={() =>
              document.getElementById("checkout-summary")?.scrollIntoView({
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
