"use client";

import { useEffect, useRef, useState } from "react";
import MoneyInput from "@/components/MoneyInput";

import LoyaltyCheckoutPanel, {
  type CheckoutLoyaltyPreview,
} from "./LoyaltyCheckoutPanel";
import Link from "next/link";
import {
  calculateGelComboPrices,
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
  // Unique identifier for this selected add-on occurrence.
  instanceId: string;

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
};

// Payment methods currently accepted by TEFF
type PaymentMethod = "CASH" | "BOLD" | "TRANSFER";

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
}: CheckoutEditorProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [gelComboOriginalPrices, setGelComboOriginalPrices] = useState<{
    manicure: number;
    pedicure: number;
  } | null>(null);
  const [recentlyAddedServiceId, setRecentlyAddedServiceId] = useState<
    number | null
  >(null);

  const selectedServiceRefs = useRef<Record<number, HTMLDivElement | null>>({});
  // Preserve the appointment and original technician for each service.
  const [selectedServices, setSelectedServices] = useState<CheckoutService[]>(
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
  const [selectedAddons, setSelectedAddons] = useState<CheckoutAddon[]>(() =>
    visitAppointments.flatMap((visitAppointment) =>
      visitAppointment.appointmentAddons.map((item) => ({
        ...item,
        instanceId: `booked-${item.id}`,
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
    "FIXED",
  );

  const [discountInput, setDiscountInput] = useState<number | "">(0);

  const [loyaltyPreview, setLoyaltyPreview] =
    useState<CheckoutLoyaltyPreview | null>(null);

  const [loyaltyLoading, setLoyaltyLoading] =
    useState(false);

  const [loyaltyError, setLoyaltyError] =
    useState("");

  const [loyaltyRefresh, setLoyaltyRefresh] =
    useState(0);

  const [appliedRewardId, setAppliedRewardId] =
    useState<number | null>(null);
  // Stores how much was paid using each payment method
  const [payments, setPayments] = useState<Record<PaymentMethod, number>>({
    CASH: 0,
    BOLD: 0,
    TRANSFER: 0,
  });
  type TechnicianTip = {
    amount: number;
    paymentMethod: PaymentMethod;
  };

  // Each technician working on the visit can receive their own tip.
  const [tipsByEmployee, setTipsByEmployee] = useState<
    Record<number, TechnicianTip>
  >(() => {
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
  // Displays a checkout error without losing the entered information
  const [checkoutError, setCheckoutError] = useState("");
  // Stores the completed sale so the checkout cannot be submitted again
  const [completedSale, setCompletedSale] = useState<CompletedSale | null>(
    null,
  );

  // Calculate the value of the services still selected for checkout
  const servicesTotal = selectedServices.reduce(
    (total, item) => total + item.bookedPrice,
    0,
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
      ? currentLoyaltyPreview?.reward ?? null
      : null;

  const loyaltyDiscount =
    activeLoyaltyReward?.discountAmount ?? 0;

  const finalTotal = Math.max(
    checkoutSubtotal - discount - loyaltyDiscount,
    0
  );

  // Refresh the server preview when checkout prices change.
  // Never retain an applied reward across financial changes.

  useEffect(() => {
    if (!loyaltyCheckoutEnabled || completedSale || isSubmitting) {
      return;
    }

    const controller = new AbortController();

    setAppliedRewardId(null);
    setLoyaltyPreview(null);
    setLoyaltyLoading(true);
    setLoyaltyError("");

    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          "/api/loyalty/checkout-preview",
          {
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
          }
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(
            data.error || "No se pudo consultar TEFF Rewards."
          );
        }

        if (!controller.signal.aborted) {
          setLoyaltyPreview(data);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setLoyaltyError(
            error instanceof Error
              ? error.message
              : "No se pudo consultar TEFF Rewards."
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

  // payments.BOLD represents the sale/tip amount allocated to Bold
  // before the customer-paid processing fee.
  const boldBase = payments.BOLD;

  // Bold charges the customer a flat $5,000 up to $100,000.
  // Above $100,000, the customer pays 5% of the Bold amount.
  const boldProcessingFee =
    boldBase <= 0 ? 0 : boldBase <= 100000 ? 5000 : Math.round(boldBase * 0.05);

  // Actual amount charged to the customer's card.
  const boldCustomerCharge = boldBase + boldProcessingFee;

  const amountPaid = Object.values(payments).reduce(
    (total, amount) => total + amount,
    0,
  );

  const remainingBalance = Math.max(amountDue - amountPaid, 0);
  const overpayment = Math.max(amountPaid - amountDue, 0);

  // Checkout is ready only when the total is paid exactly
  const canCompleteCheckout =
    selectedServices.length > 0 &&
    finalTotal > 0 &&
    (
      appliedRewardId === null ||
      activeLoyaltyReward !== null
    ) &&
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
    Boolean(gelManicure && gelPedicure) && gelComboOriginalPrices === null;

  function applyGelCombo() {
    if (!gelManicure || !gelPedicure || gelComboOriginalPrices !== null) {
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

  // Add a service to the final checkout selection
  function addService(service: AvailableService) {
    const defaultEmployeeId = visitAppointments.find(
      (item) => item.id === appointmentId,
    )?.employeeId;

    if (defaultEmployeeId === undefined) {
      setCheckoutError("No se pudo identificar la técnica de la cita.");
      return;
    }

    // Check against the latest state to prevent rapid duplicate additions.
    setSelectedServices((current) => {
      if (current.some((item) => item.service.id === service.id)) {
        return current;
      }

      return [
        ...current,
        {
          appointmentId: null,
          employeeId: defaultEmployeeId,
          bookedPrice: service.price,
          service: {
            id: service.id,
            nameEs: service.nameEs,
          },
        },
      ];
    });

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
    setSelectedAddons((current) =>
      current.map((item) =>
        item.instanceId === instanceId ? { ...item, parentServiceId } : item,
      ),
    );
  }

  // Add an add-on to the final checkout selection
  function addAddon(addon: AvailableAddon) {
    const hasMultipleTechnicians =
      new Set(visitAppointments.map((item) => item.employeeId)).size > 1;

    if (!attributedCheckoutEnabled && hasMultipleTechnicians) {
      setCheckoutError(
        "No se pueden agregar adicionales nuevos cuando varias técnicas atendieron la cita sin asignación individual.",
      );
      return;
    }

    setCheckoutError("");

    setSelectedAddons((current) => [
      ...current,
      {
        instanceId: crypto.randomUUID(),
        parentServiceId: null,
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

  // Send the verified checkout information to the server
  async function handleCompleteCheckout() {
    if (!canCompleteCheckout || isSubmitting) {
      return;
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

      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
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

          ...(activeLoyaltyReward
            ? {
                loyaltyRewardId:
                  activeLoyaltyReward.rewardId,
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
        }),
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
            <p className="font-semibold">
              TEFF Rewards
            </p>

            {completedSale.loyalty.redeemedRewardId !== null && (
              <p className="text-sm">
                ✓ Recompensa redimida correctamente.
              </p>
            )}

            {completedSale.loyalty.stampAwarded && (
              <p className="text-sm font-medium">
                ✓ Nuevo sello acumulado.
              </p>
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
    <div className="mt-6 rounded-xl border border-neutral-200 p-4">
      <p className="font-semibold text-black">Verificar Servicios</p>

      <p className="mt-1 text-sm text-neutral-500">
        Confirma que los servicios y adicionales realizados coincidan con lo que
        se cobrara al cliente.
      </p>

      <button
        type="button"
        onClick={() => setIsEditing((current) => !current)}
        className="mt-4 rounded-xl border border-neutral-300 px-4 py-2 text-sm font-semibold text-black"
      >
        {isEditing ? "Cerrar Edición" : "Editar Servicios"}
      </button>

      {isEditing && (
        <div className="mt-4 rounded-xl bg-neutral-100 p-4">
          {/* Show the services currently attached to the appointment */}
          <div>
            <p className="text-sm font-semibold text-black">
              Servicios Actuales
            </p>

            <div className="mt-3 space-y-2">
              {selectedServices.map((item) => {
                const category = getSelectedServiceCategory(item.service.id);

                return (
                  <div
                    key={item.service.id}
                    ref={(element) => {
                      selectedServiceRefs.current[item.service.id] = element;
                    }}
                    className={`flex flex-col gap-3 rounded-lg border p-4 transition-colors ${
                      recentlyAddedServiceId === item.service.id
                        ? "border-[#1F5A43] bg-green-100"
                        : (category?.cardColor ?? "border-neutral-200 bg-white")
                    }`}
                  >
                    {category && (
                      <span
                        className={`self-start rounded-lg px-3 py-1.5 text-xs font-semibold ${category.badgeColor}`}
                      >
                        {category.emoji} {category.label}
                      </span>
                    )}
                    <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                      <span className="col-span-full min-w-0 break-words text-sm font-semibold text-neutral-800">
                        {item.service.nameEs}
                      </span>

                      {attributedCheckoutEnabled && (
                        <label className="flex min-w-0 flex-col gap-1">
                          <span className="text-xs text-neutral-500">
                            Técnica responsable
                          </span>

                          <select
                            value={item.employeeId}
                            onChange={(event) =>
                              updateServiceTechnician(
                                item.service.id,
                                Number(event.target.value),
                              )
                            }
                            className="w-full min-w-0 max-w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-black"
                            aria-label={`Técnica responsable de ${item.service.nameEs}`}
                          >
                            {(() => {
                              // Only show active technicians qualified for this service.
                              const eligibleTechnicians =
                                qualifiedTechnicians.filter((technician) =>
                                  technician.employeeServices.some(
                                    (qualification) =>
                                      qualification.serviceId ===
                                      item.service.id,
                                  ),
                                );

                              const selectedIsEligible =
                                eligibleTechnicians.some(
                                  (technician) =>
                                    technician.id === item.employeeId,
                                );

                              return (
                                <>
                                  {/* Never silently reassign an ineligible technician. */}
                                  {!selectedIsEligible && (
                                    <option value={item.employeeId} disabled>
                                      Técnica actual no habilitada — seleccionar
                                      otra
                                    </option>
                                  )}

                                  {eligibleTechnicians.map((technician) => (
                                    <option
                                      key={technician.id}
                                      value={technician.id}
                                    >
                                      {technician.name}
                                    </option>
                                  ))}
                                </>
                              );
                            })()}
                          </select>
                        </label>
                      )}

                      <label className="flex min-w-0 flex-col gap-1">
                        <span className="text-xs text-neutral-500">$</span>

                        <MoneyInput
                          value={item.bookedPrice}
                          onChange={(amount) =>
                            updateServicePrice(item.service.id, amount)
                          }
                          min={0}
                          step={1000}
                          aria-label={`Precio de ${item.service.nameEs}`}
                          className="w-full min-w-0 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-right text-sm font-semibold text-black"
                        />
                      </label>

                      <button
                        type="button"
                        onClick={() => removeService(item.service.id)}
                        className="text-xs font-semibold text-red-600"
                      >
                        Quitar
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Show the add-ons currently attached to the appointment */}
          <div className="mt-5">
            <p className="text-sm font-semibold text-black">
              Adicionales Actuales
            </p>

            {selectedAddons.length > 0 ? (
              <div className="mt-3 space-y-2">
                {selectedAddons.map((item) => (
                  <div
                    key={item.addon.id}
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
                                addonItem.addon.id !== item.addon.id,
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
            ) : (
              <p className="mt-2 text-sm text-neutral-500">
                No hay adicionales en esta cita.
              </p>
            )}
          </div>

          <div className="mt-5 rounded-xl border border-green-200 bg-green-50 p-4">
            <p className="font-semibold text-black">
              💅 Promo Manos y Pies Semi — $100.000
            </p>

            <p className="mt-1 text-sm text-neutral-600">
              Manicura Gel + Pedicura Gel. Se aplica únicamente al presionar el
              botón.
            </p>

            {gelComboOriginalPrices === null ? (
              <button
                type="button"
                disabled={!canApplyGelCombo}
                onClick={applyGelCombo}
                className="mt-3 rounded-lg bg-[#1F5A43] px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                Aplicar promoción
              </button>
            ) : (
              <button
                type="button"
                onClick={removeGelCombo}
                className="mt-3 rounded-lg border border-[#1F5A43] bg-white px-4 py-2 text-sm font-semibold text-[#1F5A43]"
              >
                Quitar promoción
              </button>
            )}
          </div>

          {/* Staff can add a service that was not part of the original booking */}
          <div className="mt-5">
            <p className="text-sm font-semibold text-black">Agregar Servicio</p>

            {recentlyAddedServiceId !== null && (
              <p
                role="status"
                className="mt-2 text-sm font-medium text-green-700"
              >
                ✓ Servicio agregado correctamente
              </p>
            )}

            <div className="mt-3 space-y-2">
              {availableServices.map((service) => {
                const alreadySelected = selectedServices.some(
                  (item) => item.service.id === service.id,
                );

                const category = getStaffServiceCategory(service.category);

                return (
                  <button
                    key={service.id}
                    type="button"
                    onClick={() => addService(service)}
                    disabled={alreadySelected}
                    className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                      category?.cardColor ?? "border-neutral-200 bg-white"
                    }`}
                  >
                    <span className="min-w-0 space-y-1">
                      {category && (
                        <span
                          className={`inline-flex rounded-md px-2 py-1 text-xs font-semibold ${category.badgeColor}`}
                        >
                          {category.emoji} {category.label}
                        </span>
                      )}

                      <span className="block text-sm font-semibold text-neutral-800">
                        {service.nameEs}
                      </span>
                    </span>

                    <span className="shrink-0 text-sm font-semibold text-black">
                      ${service.price.toLocaleString("es-CO")}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Staff can add an add-on that was not part of the original booking */}
          <div className="mt-5">
            <p className="text-sm font-semibold text-black">
              Agregar Adicional
            </p>

            <div className="mt-3 space-y-2">
              {filteredAvailableAddons.map((addon) => {
                return (
                  <button
                    key={addon.id}
                    type="button"
                    onClick={() => addAddon(addon)}
                    className="flex w-full items-center justify-between rounded-lg border border-neutral-200 bg-white px-3 py-2 text-left disabled:opacity-40"
                  >
                    <span className="text-sm text-neutral-700">
                      {addon.nameEs}
                    </span>

                    <span className="text-sm font-semibold text-black">
                      ${addon.price.toLocaleString("es-CO")}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* This subtotal updates when checkout items change */}
      <div className="mt-5 border-t border-neutral-200 pt-4">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-black">Subtotal Actualizado</span>

          <span className="text-lg font-bold text-black">
            ${checkoutSubtotal.toLocaleString("es-CO")}
          </span>
        </div>
      </div>

      {/* Staff discount: fixed amount or percentage */}
      <div className="mt-4">
        <label htmlFor="discount" className="text-sm font-semibold text-black">
          Descuento
        </label>

        <div className="mt-2 flex gap-2">
          <button
            type="button"
            onClick={() => {
              setDiscountMode("FIXED");
              setDiscountInput(0);
            }}
            className={`rounded-lg px-4 py-2 text-sm font-medium ${
              discountMode === "FIXED"
                ? "bg-black text-white"
                : "border border-neutral-300 bg-white text-black"
            }`}
          >
            Valor fijo ($)
          </button>

          <button
            type="button"
            onClick={() => {
              setDiscountMode("PERCENT");
              setDiscountInput(0);
            }}
            className={`rounded-lg px-4 py-2 text-sm font-medium ${
              discountMode === "PERCENT"
                ? "bg-black text-white"
                : "border border-neutral-300 bg-white text-black"
            }`}
          >
            Porcentaje (%)
          </button>
        </div>

        <input
          id="discount"
          type="number"
          min="0"
          max={discountMode === "PERCENT" ? 100 : checkoutSubtotal}
          step={discountMode === "PERCENT" ? "0.01" : "1"}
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
          className="mt-3 w-full rounded-xl border border-neutral-300 px-4 py-3 text-black"
        />

        <p className="mt-2 text-sm text-neutral-500">
          Descuento aplicado:{" "}
          <span className="font-semibold text-black">
            ${discount.toLocaleString("es-CO")} COP
          </span>
        </p>
      </div>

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
              setAppliedRewardId(
                currentLoyaltyPreview.reward.rewardId
              );
            }
          }}
          onRemove={() => setAppliedRewardId(null)}
          onRefresh={() =>
            setLoyaltyRefresh((current) => current + 1)
          }
        />
      )}

      {/* Tips are assigned directly to the technicians who worked on the visit. */}
      <div className="mt-6">
        <p className="font-semibold text-black">Propinas</p>

        <p className="mt-1 text-sm text-neutral-500">
          Registra la propina correspondiente a cada técnica.
        </p>

        <div className="mt-4 space-y-4">
          {Object.entries(tipsByEmployee).map(([employeeIdText, tip]) => {
            const employeeId = Number(employeeIdText);

            const employeeName =
              visitAppointments.find(
                (visitAppointment) =>
                  visitAppointment.employeeId === employeeId,
              )?.employee.name ?? "Técnica";

            return (
              <div
                key={employeeId}
                className="rounded-xl border border-neutral-200 p-4"
              >
                <p className="font-semibold text-black">{employeeName}</p>

                <label
                  htmlFor={`tip-${employeeId}`}
                  className="mt-3 block text-sm font-medium text-black"
                >
                  Propina
                </label>

                <MoneyInput
                  value={tip.amount}
                  onChange={(amount) =>
                    setTipsByEmployee((current) => ({
                      ...current,
                      [employeeId]: {
                        ...current[employeeId],
                        amount,
                      },
                    }))
                  }
                  min={0}
                  step={1}
                  aria-label={`Propina de ${employeeName}`}
                  className="mt-1 w-full rounded-lg border border-neutral-300 p-3 text-black"
                />

                <label
                  htmlFor={`tip-method-${employeeId}`}
                  className="mt-3 block text-sm font-medium text-black"
                >
                  Método de la propina
                </label>

                <select
                  id={`tip-method-${employeeId}`}
                  value={tip.paymentMethod}
                  onChange={(event) => {
                    const paymentMethod = event.target.value as PaymentMethod;

                    setTipsByEmployee((current) => ({
                      ...current,
                      [employeeId]: {
                        ...current[employeeId],
                        paymentMethod,
                      },
                    }));
                  }}
                  className="mt-1 w-full rounded-lg border border-neutral-300 p-3 text-black"
                >
                  <option value="CASH">Efectivo</option>

                  <option value="BOLD">Bold / Tarjeta</option>

                  <option value="TRANSFER">Transferencia</option>
                </select>
              </div>
            );
          })}
        </div>

        {totalTips > 0 && (
          <div className="mt-4 flex justify-between text-sm">
            <span className="text-neutral-600">Total propinas</span>

            <span className="font-semibold text-black">
              ${totalTips.toLocaleString("es-CO")}
            </span>
          </div>
        )}
      </div>

      {loyaltyDiscount > 0 && (
        <div className="mt-4 flex items-center justify-between rounded-xl bg-[#F0F4EE] p-3 text-sm text-[#254F3B]">
          <span className="font-medium">
            Descuento TEFF Rewards
          </span>

          <span className="font-semibold">
            -${loyaltyDiscount.toLocaleString("es-CO")}
          </span>
        </div>
      )}

      {/* Amount that will actually be charged to the customer */}
      <div className="mt-5 border-t border-neutral-200 pt-4">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-black">Total a Cobrar</span>

          <span className="text-xl font-bold text-black">
            ${amountDue.toLocaleString("es-CO")}
          </span>
        </div>

        {/* Explain when an electronic tip is included */}
        {electronicTip > 0 && (
          <p className="mt-1 text-sm text-neutral-500">
            Incluye ${electronicTip.toLocaleString("es-CO")} de propina
          </p>
        )}
      </div>

      {/* Enter how much the customer paid with each method */}
      <div className="mt-3 space-y-3">
        <div>
          <label className="text-sm font-medium text-black">Efectivo</label>

          <MoneyInput
            value={payments.CASH}
            onChange={(amount) =>
              setPayments((current) => ({ ...current, CASH: amount }))
            }
            min={0}
            step={1}
            aria-label="Efectivo"
            className="mt-1 w-full rounded-xl border border-neutral-300 px-4 py-3 text-black"
          />
        </div>

        <div>
          <label className="text-sm font-medium text-black">
            Bold / Tarjeta
          </label>

          <MoneyInput
            value={payments.BOLD}
            onChange={(amount) =>
              setPayments((current) => ({ ...current, BOLD: amount }))
            }
            min={0}
            step={1}
            aria-label="Bold / Tarjeta"
            className="mt-1 w-full rounded-xl border border-neutral-300 px-4 py-3 text-black"
          />

          {payments.BOLD > 0 && (
            <div className="mt-2 rounded-lg bg-neutral-100 p-3 text-sm">
              <div className="flex justify-between">
                <span className="text-neutral-600">Cargo Bold</span>

                <span className="font-semibold text-black">
                  +${boldProcessingFee.toLocaleString("es-CO")}
                </span>
              </div>

              <div className="mt-2 flex justify-between border-t border-neutral-200 pt-2">
                <span className="font-semibold text-black">
                  Total en tarjeta
                </span>

                <span className="font-semibold text-black">
                  ${boldCustomerCharge.toLocaleString("es-CO")}
                </span>
              </div>
            </div>
          )}
        </div>

        <div>
          <label className="text-sm font-medium text-black">
            Transferencia
          </label>

          <MoneyInput
            value={payments.TRANSFER}
            onChange={(amount) =>
              setPayments((current) => ({ ...current, TRANSFER: amount }))
            }
            min={0}
            step={1}
            aria-label="Transferencia"
            className="mt-1 w-full rounded-xl border border-neutral-300 px-4 py-3 text-black"
          />
        </div>
      </div>

      {/* Show payment progress before completing checkout */}
      <div className="mt-5 rounded-xl bg-neutral-100 p-4">
        <div className="flex justify-between text-sm">
          <span className="text-neutral-600">Total a Pagar</span>

          <span className="font-semibold text-black">
            ${amountDue.toLocaleString("es-CO")}
          </span>
        </div>

        <div className="mt-2 flex justify-between text-sm">
          <span className="text-neutral-600">Pagado</span>

          <span className="font-semibold text-black">
            ${amountPaid.toLocaleString("es-CO")}
          </span>
        </div>

        <div className="mt-3 flex justify-between border-t border-neutral-200 pt-3">
          <span className="font-semibold text-black">Saldo Pendiente</span>

          <span className="font-semibold text-black">
            ${remainingBalance.toLocaleString("es-CO")}
          </span>
        </div>
      </div>

      {/* Warn staff if the entered payments are greater than the total */}
      {overpayment > 0 && (
        <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p03">
          <p className="text-sm font-semibold text-red-700">Pago Excedido</p>

          <p className="mt-1 text-sm text-red-200">
            El pago supera el total por ${overpayment.toLocaleString("es-CO")}.
          </p>
        </div>
      )}

      {/* Temporary checkout readiness indicator */}
      <div className="mt-4">
        <p
          className={`text-sm font-semibold ${
            canCompleteCheckout ? "text-green-700" : "text-neutral-500"
          }`}
        >
          {canCompleteCheckout
            ? "Listo para finalizar la venta"
            : "Completa el pago para continuar"}
        </p>
      </div>

      {/* Complete checkout only when payment and service validation passes */}
      <button
        type="button"
        onClick={handleCompleteCheckout}
        disabled={!canCompleteCheckout || isSubmitting}
        className="mt-4 w-full rounded-xl bg-black px-4 py-3 font-semibold text-white disabled:cursor-not-allowed disabled: opacity-40"
      >
        {isSubmitting ? "Guardando Venta..." : "Finalizar Venta"}
      </button>

      {checkoutError && (
        <p className="mt-3 text-sm font-semibold text-red-600">
          {checkoutError}
        </p>
      )}
    </div>
  );
}
