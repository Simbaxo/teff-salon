"use client";
import { BOOKING_ATTRIBUTION_CONSENT_VERSION } from "@/lib/booking/acquisition-channel";
import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import dynamic from "next/dynamic";
import { useLanguage } from "@/context/LanguageContext";
import BookingAttributionCapture, {
  getBookingAcquisitionChannel,
} from "@/components/BookingAttributionCapture";
import { supportsBookingDesignPhoto } from "@/lib/booking/design-photo";
import { getBookingConfirmationStatus } from "@/lib/booking/confirmation-status";
import {
  getTeffCurrentMinutes,
  getTeffDayOfWeek,
  getTeffToday,
} from "@/lib/datetime";
import { getHolidayHours, isOutsideHolidayHours } from "@/lib/appointments/holiday-hours";
import type { CountryCode } from "libphonenumber-js";
import {
  checkSlotAvailability,
  type BookingBusyInterval,
} from "@/lib/booking/check-slot-availability";
import {
  getBookingExperiences,
  toggleExperienceServices,
} from "@/lib/booking/experiences";
import { BookingExperiences, ExperienceCategory } from "./BookingExperiences";
import {
  compareBookingServiceOrder,
  getBookingServiceDescription,
  isNailRepairAddon,
} from "@/lib/booking/catalog-presentation";

type BookingPhoneSupport = {
  Input: typeof import("@/components/InternationalPhoneInput").default;
  parse: typeof import("@/lib/international-phone").parseInternationalPhone;
};

async function loadBookingPhoneSupport(): Promise<BookingPhoneSupport> {
  const [input, phone] = await Promise.all([
    import("@/components/InternationalPhoneInput"),
    import("@/lib/international-phone"),
  ]);

  return {
    Input: input.default,
    parse: phone.parseInternationalPhone,
  };
}

function BookingSectionLoading() {
  const { language } = useLanguage();

  return (
    <p role="status" className="py-4 text-sm text-neutral-500">
      {language === "es" ? "Cargando…" : "Loading…"}
    </p>
  );
}

const BookingDesignPhoto = dynamic(() => import("./BookingDesignPhoto"), {
  loading: BookingSectionLoading,
});

const RewardsAuthForm = dynamic(() => import("../rewards/RewardsAuthForm"), {
  loading: BookingSectionLoading,
});

// Temporary service photos, mapped by database service ID.
// Replace these files with real TEFF photography as it becomes available.
const SERVICE_IMAGES: Record<number, string> = {
  1: "/images/services/semipermanente.webp",
  2: "/images/services/pedicure.webp",
  3: "/images/services/base-rubber.webp",
  10: "/images/services/acrilico.webp",
  12: "/images/services/extensions.webp",
  13: "/images/services/polygel.webp",
  14: "/images/services/dip-powder.webp",
  21: "/images/services/lashes.webp",
  40: "/images/services/brows.webp",
  47: "/images/services/facial.webp",
};
// Generate available start times based on TEFF's business hours
function getTimeSlots(date: string) {
  if (!date) return [];

  const holiday = getHolidayHours(date);
  if (holiday?.closed) return [];
  const dayOfWeek = getTeffDayOfWeek(date);

  const openingMinutes = holiday
    ? holiday.openingMinutes
    : dayOfWeek === 0 ? 10 * 60 + 30 : 9 * 60 + 30;

  const latestStartMinutes = holiday
    ? holiday.closingMinutes - 30
    : dayOfWeek === 0 ? 17 * 60 : 18 * 60 + 30;

  const slots: string[] = [];

  // Create 30-minute start time throughout the day
  for (
    let minutes = openingMinutes;
    minutes <= latestStartMinutes;
    minutes += 30
  ) {
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;

    slots.push(
      `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`,
    );
  }

  return slots;
}

// Create a Service Type
type Service = {
  id: number;
  nameEs: string;
  nameEn: string;
  category: string;
  price: number;
  estimatedDuration: number;
  requiresApproval: boolean;
  active: boolean;
};

// Create Employee Type
type Employee = {
  id: number;
  name: string;
  active: boolean;
};

// Create Employee Services
type EmployeeService = {
  employeeId: number;
  serviceId: number;
};

// Create Addon type
type Addon = {
  id: number;
  nameEs: string;
  nameEn: string;
  price: number;
  estimatedDuration: number;
  active: boolean;
};

// Connects services to the add-ons they support
type ServiceAddon = {
  serviceId: number;
  addonId: number;
};

type RewardsBookingMember = {
  name: string;
  phone: string;
  email: string | null;
  appointmentWhatsappConsent: boolean | null;
};

export default function BookPage() {
  // State
  const { language } = useLanguage();

  // Scroll target for booking-stage navigation.
  const bookingStageRef = useRef<HTMLDivElement>(null);

  // Only scroll after an intentional booking-stage transition.
  const pendingStageScrollRef = useRef(false);

  // Customers choose a service category before viewing the full service list
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  // Separates service browsing from appointment configuration
  const [servicesConfirmed, setServicesConfirmed] = useState(false);
  // Tracks when the customer has finished choosing optional add-ons
  const [addonsConfirmed, setAddonsConfirmed] = useState(false);
  // Controls the separate technician, date, and time scheduling stage.
  const [scheduleStarted, setScheduleStarted] = useState(false);

  const serviceCategories = [
    {
      id: "NAILS",
      emoji: "💅",
      image: "/images/services/semipermanente.webp",
      nameEs: "Uñas",
      nameEn: "Nails",
      descriptionEs: "Manicure, Pedicure y Extensiones",
      descriptionEn: "Manicure, Pedicure and Extensions",
    },
    {
      id: "LASHES",
      emoji: "👁️",
      image: "/images/services/lashes-cover.webp",
      nameEs: "Pestañas",
      nameEn: "Lashes",
      descriptionEs: "Sets, Retoques y Lifting",
      descriptionEn: "Sets, Fills and Lifting",
    },
    {
      id: "BROWS",
      emoji: "✨",
      image: "/images/services/brows.webp",
      nameEs: "Cejas y Depilación",
      nameEn: "Brows & Waxing",
      descriptionEs: "Laminado, Henna y Depilación",
      descriptionEn: "Lamination, Henna and Waxing",
    },
    {
      id: "ESTHETICS",
      emoji: "🧖‍♀️",
      image: "/images/services/facial.webp",
      nameEs: "Estética",
      nameEn: "Esthetics",
      descriptionEs: "Faciales y Tratamientos",
      descriptionEn: "Facials and Treatments",
    },
  ];
  const [selectedServices, setSelectedServices] = useState<number[]>([]);

  // Each add-on selection belongs to a specific service.
  // This allows the same add-on, such as Retiro, to be used for both hands and feet.
  const [selectedAddons, setSelectedAddons] = useState<
    { addonId: number; serviceId: number }[]
  >([]);
  // Stores the technician choice for each selected service
  // This allows one booking to contain services from different specialists
  const [technicianChoicesByService, setSelectedEmployeesByService] = useState<
    Record<number, number | "any">
  >({});
  const [selectedDate, setSelectedDate] = useState(getTeffToday());
  const [selectedTime, setSelectedTime] = useState("");
  const [customerName, setCustomerName] = useState("");
  // Colombia is the default because TEFF is located in Medellin
  const [phoneCountry, setPhoneCountry] = useState<CountryCode>("CO");

  const [phoneSupport, setPhoneSupport] = useState<BookingPhoneSupport | null>(
    null,
  );

  const [phoneSupportError, setPhoneSupportError] = useState(false);
  const [phoneSupportRetry, setPhoneSupportRetry] = useState(0);
  const [customerPhone, setCustomerPhone] = useState("");
  const [noPhone, setNoPhone] = useState(false);
  const [rewardsMember, setRewardsMember] =
    useState<RewardsBookingMember | null>(null);
  const [rewardsSignInAvailable, setRewardsSignInAvailable] = useState(false);
  const [rewardsSignInOpen, setRewardsSignInOpen] = useState(false);
  const bookingPhoneEditedRef = useRef(false);

  const [whatsappConsent, setWhatsappConsent] = useState(false);
  const [appointmentWhatsappConsent, setAppointmentWhatsappConsent] =
    useState(false);

  // Show a confirmation before allowing customers to skip their phone number.
  const [showSkipPhoneConfirmation, setShowSkipPhoneConfirmation] =
    useState(false);

  const [customerEmail, setCustomerEmail] = useState("");
  const [customerNotes, setCustomerNotes] = useState("");
  const [designPhoto, setDesignPhoto] = useState<File | null>(null);
  const [isProcessingPhoto, setIsProcessingPhoto] = useState(false);
  const [isReviewing, setIsReviewing] = useState(false);
  const [catalogStatus, setCatalogStatus] = useState<
    "loading" | "ready" | "error"
  >("loading");
  const [services, setServices] = useState<Service[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [employeeServices, setEmployeeServices] = useState<EmployeeService[]>(
    [],
  );
  const [addons, setAddons] = useState<Addon[]>([]);
  const [serviceAddons, setServiceAddons] = useState<ServiceAddon[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [bookingError, setBookingError] = useState("");
  const [bookingSuccess, setBookingSuccess] = useState(false);
  type BookingConfirmationAppointment = {
    id: number;
    startTime: string;
    status: string;

    employee: {
      id: number;
      name: string;
    };

    appointmentServices: {
      serviceId: number;
      bookedPrice: number;
      bookedDuration: number;
    }[];
  };

  const [confirmationAppointments, setConfirmationAppointments] = useState<
    BookingConfirmationAppointment[]
  >([]);
  const [availability, setAvailability] = useState<{
    date: string;
    status: "ready" | "error";
    busyIntervals: BookingBusyInterval[];
  } | null>(null);

  const [availabilityRetry, setAvailabilityRetry] = useState(0);

  useEffect(() => {
    if (!pendingStageScrollRef.current) {
      return;
    }

    pendingStageScrollRef.current = false;

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    bookingStageRef.current?.scrollIntoView({
      behavior: prefersReducedMotion ? "instant" : "smooth",
      block: "start",
    });
  }, [servicesConfirmed, scheduleStarted, isReviewing]);

  useEffect(() => {
    if (bookingSuccess) {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }
  }, [bookingSuccess]);

  const refreshRewardsBookingProfile = useCallback(
    async (signal?: AbortSignal, useSavedDetails = false) => {
      try {
        const response = await fetch("/api/loyalty/booking-profile", {
          cache: "no-store",
          signal,
        });

        if (!response.ok) return false;

        const { available, member } = (await response.json()) as {
          available: boolean;
          member: RewardsBookingMember | null;
        };

        if (signal?.aborted) return false;

        setRewardsSignInAvailable(available);
        setRewardsMember(member);

        if (!member) return false;

        setCustomerName((current) =>
          useSavedDetails ? member.name : current || member.name,
        );
        setCustomerEmail((current) =>
          useSavedDetails
            ? (member.email ?? "")
            : current || member.email || "",
        );

        const { parseInternationalPhone } =
          await import("@/lib/international-phone");

        if (signal?.aborted) return false;

        const phone = parseInternationalPhone(member.phone);

        if (
          (useSavedDetails || !bookingPhoneEditedRef.current) &&
          phone?.isValid &&
          phone.country
        ) {
          setPhoneCountry(phone.country);
          setCustomerPhone(phone.nationalNumber);
          setNoPhone(false);
          setWhatsappConsent(false);
          setAppointmentWhatsappConsent(false);
        }

        return true;
      } catch {
        // A profile lookup failure still lets customers book manually.
        return false;
      }
    },
    [],
  );

  useEffect(() => {
    const controller = new AbortController();
    void refreshRewardsBookingProfile(controller.signal);
    return () => controller.abort();
  }, [refreshRewardsBookingProfile]);

  // Load phone validation while the customer configures their reservation.
  useEffect(() => {
    if (!servicesConfirmed || phoneSupport) return;

    let cancelled = false;

    loadBookingPhoneSupport()
      .then((support) => {
        if (cancelled) return;

        setPhoneSupport(support);
        setPhoneSupportError(false);
      })
      .catch(() => {
        if (!cancelled) {
          setPhoneSupportError(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [servicesConfirmed, phoneSupport, phoneSupportRetry]);

  // Load the entire booking catalog in one API request.
  useEffect(() => {
    const controller = new AbortController();

    async function loadCatalog() {
      try {
        const response = await fetch("/api/booking/catalog", {
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error("Unable to load booking catalog");
        }

        const data = await response.json();

        if (controller.signal.aborted) return;

        setServices(data.services);
        setEmployees(data.employees);
        setEmployeeServices(data.employeeServices);
        setAddons(data.addons);
        setServiceAddons(data.serviceAddons);

        setCatalogStatus("ready");
      } catch {
        if (controller.signal.aborted) return;

        setCatalogStatus("error");
      }
    }

    void loadCatalog();

    // Cancel the request if the customer leaves the page.
    return () => controller.abort();
  }, []);

  // Functions
  const bookingExperiences = getBookingExperiences(services, employeeServices);

  const availableAddonIds = serviceAddons
    .filter((relation) => selectedServices.includes(relation.serviceId))
    .map((relation) => relation.addonId);

  // Show Nail Repair first in the customer booking add-ons.
  // Preserve the existing order of all other add-ons.
  const availableAddons = addons
    .filter((addon) => availableAddonIds.includes(addon.id))
    .sort((a, b) => Number(isNailRepairAddon(b)) - Number(isNailRepairAddon(a)));

  // Select or remove an add-on for a specific service.
  // The same add-on can be selected once for each service.
  function toggleAddon(addonId: number, serviceId: number) {
    setSelectedAddons((current) => {
      const isSelected = current.some(
        (selection) =>
          selection.addonId === addonId && selection.serviceId === serviceId,
      );

      if (isSelected) {
        return current.filter(
          (selection) =>
            !(
              selection.addonId === addonId && selection.serviceId === serviceId
            ),
        );
      }

      return [...current, { addonId, serviceId }];
    });
  }

  // Find Selected Services Data
  const selectedServiceDetails = services.filter((service) =>
    selectedServices.includes(service.id),
  );

  // Build the selected add-on details while preserving duplicate add-ons
  // assigned to different services, such as Retiro for hands and feet.
  const selectedAddonDetails = selectedAddons
    .map((selection) => {
      const addon = addons.find((item) => item.id === selection.addonId);

      if (!addon) {
        return null;
      }

      return {
        ...addon,
        serviceId: selection.serviceId,
      };
    })
    .filter((addon): addon is NonNullable<typeof addon> => addon !== null);

  // Apply single-service and experience selections through the same cleanup.
  function updateServiceSelection(nextServiceIds: number[]) {
    const removedServiceIds = selectedServices.filter(
      (id) => !nextServiceIds.includes(id),
    );

    setSelectedServices(nextServiceIds);

    // Clear the photo when the last eligible service is removed.
    if (
      removedServiceIds.length > 0 &&
      !selectedServiceDetails.some(
        (service) =>
          nextServiceIds.includes(service.id) &&
          supportsBookingDesignPhoto(service),
      )
    ) {
      setDesignPhoto(null);
    }

    // Remove add-ons belonging to a removed service.
    if (removedServiceIds.length > 0) {
      setSelectedAddons((current) =>
        current.filter(
          (selection) => !removedServiceIds.includes(selection.serviceId),
        ),
      );
    }
  }

  function toggleService(serviceId: number) {
    updateServiceSelection(
      toggleExperienceServices(selectedServices, [serviceId]),
    );
  }

  function toggleExperience(serviceIds: number[]) {
    updateServiceSelection(
      toggleExperienceServices(selectedServices, serviceIds),
    );
  }

  // Find the technicians qualified for each individual selected service
  // This supports bookings that may require different specialist
  const serviceAssignments = selectedServiceDetails.map((service) => {
    const qualifiedForService = employees.filter((employee) =>
      employeeServices.some(
        (relation) =>
          relation.employeeId === employee.id &&
          relation.serviceId === service.id,
      ),
    );

    return {
      service,
      qualifiedEmployees: qualifiedForService,
    };
  });

  // Resolve technician choices during rendering instead of
  // synchronizing derived state inside an effect.
  const selectedEmployeesByService: Record<number, number | "any"> = {};

  for (const assignment of serviceAssignments) {
    const serviceId = assignment.service.id;
    const qualified = assignment.qualifiedEmployees;
    const savedChoice = technicianChoicesByService[serviceId];

    // Automatically assign the only qualified technician.
    if (qualified.length === 1) {
      selectedEmployeesByService[serviceId] = qualified[0].id;
      continue;
    }

    // Preserve an explicitly selected, qualified technician.
    if (
      typeof savedChoice === "number" &&
      qualified.some((employee) => employee.id === savedChoice)
    ) {
      selectedEmployeesByService[serviceId] = savedChoice;
      continue;
    }

    // Otherwise default to Any Technician.
    if (qualified.length > 1) {
      selectedEmployeesByService[serviceId] = "any";
    }
  }

  // Nail services share one customer-facing technician choice.
  // Staff can split the individual appointments later if needed.
  function selectNailTechnician(employeeId: number | "any") {
    const nailServiceIds = selectedServiceDetails
      .filter((service) => service.category === "NAILS")
      .map((service) => service.id);

    setSelectedEmployeesByService((current) => {
      const updated = { ...current };

      for (const serviceId of nailServiceIds) {
        updated[serviceId] = employeeId;
      }

      return updated;
    });

    // Changing technician availability can change valid time slots.
    setSelectedTime("");
  }

  const selectedNailAssignments = serviceAssignments.filter(
    ({ service }) => service.category === "NAILS",
  );

  const qualifiedNailEmployees =
    selectedNailAssignments.length > 0
      ? selectedNailAssignments[0].qualifiedEmployees.filter((employee) =>
          selectedNailAssignments.every(({ qualifiedEmployees }) =>
            qualifiedEmployees.some(
              (qualifiedEmployee) => qualifiedEmployee.id === employee.id,
            ),
          ),
        )
      : [];

  // Every selected service must have a technician choice before scheduling
  const allServicesHaveTechnicians =
    serviceAssignments.length > 0 &&
    serviceAssignments.every(
      ({ service, qualifiedEmployees }) =>
        qualifiedEmployees.length > 0 &&
        selectedEmployeesByService[service.id] !== undefined,
    );

  // Calculate Price
  const serviceTotal = selectedServiceDetails.reduce(
    (total, service) => total + service.price,
    0,
  );

  const addonTotal = selectedAddonDetails.reduce(
    (total, addon) => total + addon.price,
    0,
  );

  const totalPrice = serviceTotal + addonTotal;

  // Calculate Duration
  const serviceDuration = selectedServiceDetails.reduce(
    (total, service) => total + service.estimatedDuration,
    0,
  );

  const addonDuration = selectedAddonDetails.reduce(
    (total, addon) => total + addon.estimatedDuration,
    0,
  );

  const totalDuration = serviceDuration + addonDuration;

  // Make Time Slots respect Appointment Duration
  function timeToMinutes(time: string) {
    const [hours, minutes] = time.split(":").map(Number);

    return hours * 60 + minutes;
  }

  // Convert stored 24-hour time into a customer-friendly AM/P display
  function formatTime(time: string) {
    const [hours, minutes] = time.split(":").map(Number);

    const period = hours >= 12 ? "PM" : "AM";
    const displayHour = hours % 12 || 12;

    return `${displayHour}:${minutes.toString().padStart(2, "0")} ${period}`;
  }

  // Display customer-facing dates in Colombian DD-MM-YYYY format
  function formatDate(date: string) {
    const [year, month, day] = date.split("-");

    return `${day}-${month}-${year}`;
  }

  const timeSlots = getTimeSlots(selectedDate);

  const holidayHours = getHolidayHours(selectedDate);

  // Build the complete duration for each selected service.
  // Add-ons extend only the service they belong to.
  const availabilityServiceBlocks = serviceAssignments.map(
    ({ service, qualifiedEmployees }) => {
      const addonMinutes = selectedAddonDetails
        .filter((addon) => addon.serviceId === service.id)
        .reduce((total, addon) => total + addon.estimatedDuration, 0);

      return {
        serviceId: service.id,
        category: service.category,
        duration: service.estimatedDuration + addonMinutes,
        requestedEmployeeId: selectedEmployeesByService[service.id],
        qualifiedEmployeeIds: qualifiedEmployees.map((employee) => employee.id),
      };
    },
  );

  // Only use availability that belongs to the currently selected date.
  const availabilityReady =
    availability?.date === selectedDate && availability.status === "ready";

  const availabilityError =
    availability?.date === selectedDate && availability.status === "error";

  const busyIntervals = availabilityReady ? availability.busyIntervals : [];

  // Evaluate the entire sequential booking rather than
  // checking each service independently.
  const availableTimeSlots = timeSlots.filter((time) => {
    // Never display unverified time slots.
    if (!availabilityReady) return false;
    const bookingStart = timeToMinutes(time);

    // Prevent selecting a time already passed in Medellín.
    if (
      selectedDate === getTeffToday() &&
      bookingStart <= getTeffCurrentMinutes()
    ) {
      return false;
    }

    // All consecutive services and add-ons must finish by holiday closing.
    if (isOutsideHolidayHours(
      selectedDate,
      bookingStart,
      availabilityServiceBlocks.reduce((total, block) => total + block.duration, 0),
    )) {
      return false;
    }

    // Do not offer times before technician choices are ready.
    if (!allServicesHaveTechnicians) {
      return false;
    }

    const result = checkSlotAvailability({
      startMinutes: bookingStart,
      blocks: availabilityServiceBlocks,
      busyIntervals,
    });

    return result.available;
  });

  const hasSelectedAvailableTime = availableTimeSlots.includes(selectedTime);

  // Validate and format the customer's international phone number.
  const PhoneInput = phoneSupport?.Input;

  const parsedCustomerPhone =
    phoneSupport?.parse(customerPhone, phoneCountry) ?? null;

  const normalizedCustomerPhone = parsedCustomerPhone?.isValid
    ? parsedCustomerPhone.internationalNumber
    : null;

  const bookingRewardsMember =
    !noPhone && rewardsMember?.phone === normalizedCustomerPhone
      ? rewardsMember
      : null;
  const appointmentWhatsappPreference =
    bookingRewardsMember?.appointmentWhatsappConsent ?? null;

  const canAttachDesign = selectedServiceDetails.some(
    supportsBookingDesignPhoto,
  );

  const photoRequiresPhone = Boolean(
    canAttachDesign && designPhoto && !normalizedCustomerPhone,
  );

  const displayCustomerPhone = noPhone
    ? language === "es"
      ? "Sin teléfono"
      : "No phone"
    : (parsedCustomerPhone?.formattedNumber ?? customerPhone);

  // The scheduling stage begin after add-on are completed
  // or immediately when selected services have no add-ons
  const isScheduleStage =
    servicesConfirmed && (scheduleStarted || availableAddons.length === 0);

  const shouldLoadAvailability =
    isScheduleStage &&
    (availableAddons.length === 0 || addonsConfirmed) &&
    allServicesHaveTechnicians &&
    Boolean(selectedDate);

  // Load live availability only when customers reach scheduling.
  useEffect(() => {
    if (!shouldLoadAvailability) return;

    const controller = new AbortController();

    async function loadAvailability() {
      try {
        const response = await fetch(
          `/api/booking/availability?date=${encodeURIComponent(selectedDate)}`,
          {
            cache: "no-store",
            signal: controller.signal,
          },
        );

        if (!response.ok) {
          throw new Error("Unable to load availability");
        }

        const data = await response.json();

        if (controller.signal.aborted) return;

        setAvailability({
          date: data.date,
          status: "ready",
          busyIntervals: data.busyIntervals,
        });
      } catch {
        if (controller.signal.aborted) return;

        setAvailability({
          date: selectedDate,
          status: "error",
          busyIntervals: [],
        });
      }
    }

    void loadAvailability();

    // Cancel outdated requests when the selected date changes.
    return () => controller.abort();
  }, [shouldLoadAvailability, selectedDate, availabilityRetry]);

  // Customer-facing booking progress.
  // Service selection = 1
  // Add-ons, technician, scheduling and contact details = 2
  // Final booking review = 3
  const bookingProgressStep = !servicesConfirmed ? 1 : isReviewing ? 3 : 2;

  // Confirm Booking Details
  async function handleConfirmBooking() {
    if (isSubmitting || isProcessingPhoto || photoRequiresPhone) return;

    try {
      setIsSubmitting(true);
      setBookingError("");

      // Submit only a validated international number or an explicit skip.
      const fullCustomerPhone = noPhone ? "" : normalizedCustomerPhone;

      if (fullCustomerPhone === null) {
        throw new Error(
          language === "es"
            ? "Ingresa un número de teléfono válido."
            : "Enter a valid phone number.",
        );
      }

      const bookingPayload = {
        acquisitionChannel: getBookingAcquisitionChannel(),
        acquisitionConsentVersion: BOOKING_ATTRIBUTION_CONSENT_VERSION,
        customerName,
        customerPhone: fullCustomerPhone,
        whatsappConsent:
          fullCustomerPhone !== "" && !bookingRewardsMember && whatsappConsent,
        appointmentWhatsappConsent:
          bookingRewardsMember && appointmentWhatsappPreference === null
            ? appointmentWhatsappConsent
            : undefined,
        customerEmail,
        customerNotes,
        // Send one technician choice for each selected service.
        serviceAssignments: serviceAssignments.map(({ service }) => ({
          serviceId: service.id,
          employeeId: selectedEmployeesByService[service.id],
        })),
        date: selectedDate,
        startTime: selectedTime,
        serviceIds: selectedServices,
        // Tell the API which service each selected add-on belongs to.
        addonAssignments: selectedAddons.map((selection) => ({
          addonId: selection.addonId,
          serviceId: selection.serviceId,
        })),
      };

      const form = canAttachDesign && designPhoto ? new FormData() : null;
      if (form && designPhoto) {
        form.set("booking", JSON.stringify(bookingPayload));
        form.set("designPhoto", designPhoto);
      }

      const response = await fetch("/api/bookings", {
        method: "POST",
        headers: form ? undefined : { "Content-Type": "application/json" },
        body: form ?? JSON.stringify(bookingPayload),
      });

      if (form && response.status === 429) {
        setBookingError(
          language === "es"
            ? "Has alcanzado el límite de fotos. Intenta más tarde o selecciona Editar para reservar sin foto."
            : "You've reached the photo upload limit. Try again later or select Edit to book without a photo.",
        );
        return;
      }

      if (form && response.status === 503) {
        setBookingError(
          language === "es"
            ? "El servicio de fotos no está disponible temporalmente. Selecciona Editar para reservar sin foto."
            : "Photo uploads are temporarily unavailable. Select Edit to book without a photo.",
        );
        return;
      }

      if (form && response.status === 413) {
        setBookingError(
          language === "es"
            ? "La imagen es demasiado grande. Selecciona Editar para cambiarla o quitarla."
            : "The image is too large. Select Edit to replace or remove it.",
        );
        return;
      }

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Booking failed");
      }

      // Save the appointments returned by the server so the confirmation
      // shows the technician actually assigned to each service.
      setConfirmationAppointments(data.appointments ?? []);

      setBookingSuccess(true);
      setIsReviewing(false);
    } catch (error) {
      console.error(error);

      if (error instanceof Error) {
        if (error.message === "This appointment time is no longer available") {
          setBookingError(
            language === "es"
              ? "Este horario acaba de ser reservado. Por favor, selecciona otro horario."
              : "This time was just booked. Please select another time.",
          );
        } else {
          setBookingError(
            language === "es"
              ? "No se pudo crear la cita. Inténtalo de nuevo"
              : "the appointment could not be created. Please try again.",
          );
        }
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  // Information used by the customer confirmation screen.
  const confirmationServices = serviceAssignments.map(({ service }) => {
    const addonItems = selectedAddons
      .filter((selection) => selection.serviceId === service.id)
      .map((selection) =>
        addons.find((addon) => addon.id === selection.addonId),
      )
      .filter(
        (addon): addon is NonNullable<typeof addon> => addon !== undefined,
      );

    return {
      service,
      addons: addonItems,
    };
  });

  const confirmationTotal = confirmationServices.reduce(
    (total, item) =>
      total +
      item.service.price +
      item.addons.reduce((addonTotal, addon) => addonTotal + addon.price, 0),
    0,
  );

  // Use the tested helper to determine the actual booking status.
  const bookingConfirmationStatus = getBookingConfirmationStatus(
    confirmationAppointments,
    confirmationServices.length,
  );

  const allServicesBooked = bookingConfirmationStatus === "CONFIRMED";

  const allServicesRequested = bookingConfirmationStatus === "REQUESTED";

  const hasMixedApprovalStatuses = bookingConfirmationStatus === "MIXED";

  function formatConfirmationDate(date: string) {
    if (!date) {
      return "";
    }

    return new Intl.DateTimeFormat(language === "es" ? "es-CO" : "en-US", {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    }).format(new Date(`${date}T12:00:00.000Z`));
  }

  return (
    <main lang={language} className="min-h-screen bg-neutral-100 px-6 py-12">
      <BookingAttributionCapture />

      {bookingSuccess && (
        <div className="mx-auto mt-4 max-w-2xl sm:mt-8">
          <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm sm:p-8">
            {/* TEFF branding */}
            <div className="mb-7 flex flex-col items-center text-center sm:mb-9">
              <div className="font-serif text-4xl font-normal tracking-[0.3em] text-black sm:text-5xl">
                TEFF
              </div>

              <div className="mt-1 text-[9px] font-semibold uppercase tracking-[0.35em] text-black">
                BEAUTY SALON
              </div>

              <div
                aria-hidden="true"
                className="mt-5 h-px w-16 bg-[#1F5A43]/50"
              />
            </div>

            {/* Confirmation status icon */}
            <div
              className={`mx-auto flex h-16 w-16 items-center justify-center rounded-full border ${
                allServicesBooked
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : allServicesRequested
                    ? "border-amber-200 bg-amber-50 text-amber-700"
                    : "border-neutral-200 bg-neutral-50 text-neutral-600"
              }`}
            >
              {allServicesBooked ? (
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-9 w-9"
                  aria-hidden="true"
                >
                  <path d="M5 12.5l4.5 4.5L19 7" />
                </svg>
              ) : allServicesRequested ? (
                <span className="text-3xl" aria-hidden="true">
                  ⏳
                </span>
              ) : (
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-8 w-8"
                  aria-hidden="true"
                >
                  <rect x="5" y="4" width="14" height="17" rx="2" />
                  <path d="M9 4.5h6M9 11h6M9 15h4" />
                </svg>
              )}
            </div>

            <div className="mt-6 text-center">
              <h2 className="text-2xl font-semibold leading-tight tracking-tight text-black sm:text-3xl">
                {allServicesBooked
                  ? language === "es"
                    ? "¡Cita confirmada!"
                    : "Appointment confirmed!"
                  : allServicesRequested
                    ? language === "es"
                      ? "¡Solicitud recibida!"
                      : "Request received!"
                    : hasMixedApprovalStatuses
                      ? language === "es"
                        ? "¡Reserva recibida!"
                        : "Booking received!"
                      : language === "es"
                        ? "¡Reserva recibida!"
                        : "Booking received!"}
              </h2>

              {/* Show the appropriate message based on booking approval status. */}
              <p className="mx-auto mt-3 max-w-md text-sm leading-7 text-neutral-600 sm:text-base">
                {allServicesBooked ? (
                  <>
                    <span className="block text-xl font-semibold text-[#1F5A43]">
                      {customerName.trim().split(/\s+/)[0]}{" "}
                      <span aria-hidden="true">💗</span>
                    </span>

                    <span className="mt-2 block text-sm leading-6 text-neutral-600 sm:text-base">
                      {language === "es"
                        ? "¡Gracias por elegir TEFF! Nos encantará recibirte."
                        : "Thank you for choosing TEFF! We look forward to welcoming you."}
                    </span>
                  </>
                ) : allServicesRequested ? (
                  language === "es" ? (
                    "Recibimos tu solicitud. Tus servicios están pendientes de aprobación por TEFF."
                  ) : (
                    "We received your request. Your services are awaiting approval from TEFF."
                  )
                ) : hasMixedApprovalStatuses ? (
                  language === "es" ? (
                    "Algunos servicios están confirmados y otros pendientes de aprobación. Revisa el estado de cada servicio a continuación."
                  ) : (
                    "Some services are confirmed while others are awaiting approval. Review each service's status below."
                  )
                ) : language === "es" ? (
                  "Recibimos tu reserva, pero no pudimos verificar el estado de todos los servicios. Comunícate con TEFF para confirmar los detalles."
                ) : (
                  "We received your booking, but couldn't verify every service's status. Please contact TEFF to confirm the details."
                )}
              </p>
            </div>

            {/* Date and starting time */}
            <div className="mt-6 rounded-2xl border border-neutral-200 bg-neutral-50/50 p-5 text-left sm:mt-8 sm:p-6">
              {/* Appointment summary heading */}
              <h3 className="mb-5 text-xl font-semibold tracking-tight text-black sm:text-2xl">
                {language === "es"
                  ? "Tu próxima cita"
                  : "Your upcoming appointment"}
              </h3>

              {/* Appointment date and starting time */}
              <div className="flex items-start gap-3 text-left">
                <svg
                  className="mt-0.5 h-5 w-5 shrink-0 text-neutral-500"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="3" y="5" width="18" height="16" rx="2" />
                  <path d="M7 3v4M17 3v4M3 10h18" />
                </svg>

                <p className="font-medium leading-6 text-black">
                  {formatConfirmationDate(selectedDate)}
                  <span className="mx-2 text-neutral-400">·</span>
                  {formatTime(selectedTime)}
                </p>
              </div>

              {/* Services, add-ons, and assigned technicians */}
              <div className="mt-6 space-y-5 border-t border-neutral-200 pt-5 text-left">
                {confirmationServices.map((item, index) => {
                  const createdAppointment = confirmationAppointments.find(
                    (appointment) =>
                      appointment.appointmentServices.some(
                        (appointmentService) =>
                          appointmentService.serviceId === item.service.id,
                      ),
                  );

                  return (
                    <div
                      key={item.service.id}
                      className="border-b border-neutral-200/70 pb-5 last:border-b-0 last:pb-0"
                    >
                      {confirmationServices.length > 1 && (
                        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-neutral-400">
                          {language === "es"
                            ? `Servicio ${index + 1} de ${confirmationServices.length}`
                            : `Service ${index + 1} of ${confirmationServices.length}`}
                        </p>
                      )}

                      {/* Individual appointment approval status */}
                      {createdAppointment && (
                        <div className="mb-3">
                          <span
                            className={`inline-flex rounded-full border px-3 py-1 text-xs font-semibold ${
                              createdAppointment.status === "BOOKED"
                                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                : createdAppointment.status === "REQUESTED"
                                  ? "border-amber-200 bg-amber-50 text-amber-700"
                                  : "border-neutral-200 bg-neutral-50 text-neutral-600"
                            }`}
                          >
                            {createdAppointment.status === "BOOKED"
                              ? language === "es"
                                ? "Confirmado"
                                : "Confirmed"
                              : createdAppointment.status === "REQUESTED"
                                ? language === "es"
                                  ? "Pendiente de aprobación"
                                  : "Pending approval"
                                : language === "es"
                                  ? "Estado por verificar"
                                  : "Status to verify"}
                          </span>
                        </div>
                      )}

                      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 sm:flex-nowrap">
                        {/* Service name with decorative icon */}
                        <div className="flex min-w-0 items-start gap-3">
                          <svg
                            className="mt-0.5 h-5 w-5 shrink-0 text-[#1F5A43]"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <path d="M12 2l2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5L12 2z" />
                          </svg>

                          <p className="font-semibold leading-6 text-neutral-900">
                            {language === "es"
                              ? item.service.nameEs
                              : item.service.nameEn}
                          </p>
                        </div>

                        <p className="shrink-0 whitespace-nowrap text-base font-semibold tracking-tight text-black">
                          ${item.service.price.toLocaleString("es-CO")}
                        </p>
                      </div>

                      {/* Display the assigned technician and individual service time. */}
                      {createdAppointment && (
                        <div className="mt-3 flex items-start gap-3">
                          <svg
                            className="mt-0.5 h-5 w-5 shrink-0 text-neutral-500"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <circle cx="12" cy="8" r="4" />
                            <path d="M4 21v-2a8 8 0 0 1 16 0v2" />
                          </svg>

                          <p className="text-sm leading-6 text-neutral-600">
                            {language === "es"
                              ? "Profesional: "
                              : "Professional: "}
                            <span className="font-medium text-black">
                              {createdAppointment.employee.name}
                            </span>
                            {/* Keep the individual service time together on narrow screens. */}
                            <span
                              className={`whitespace-nowrap text-neutral-400 ${
                                confirmationServices.length === 1
                                  ? "hidden sm:inline-block"
                                  : "inline-block"
                              }`}
                            >
                              {" · "}
                              {formatTime(createdAppointment.startTime)}
                            </span>
                          </p>
                        </div>
                      )}

                      {item.addons.map((addon) => (
                        <div
                          key={addon.id}
                          className="mt-2 flex items-start justify-between gap-4 text-sm text-neutral-500"
                        >
                          <span>
                            + {language === "es" ? addon.nameEs : addon.nameEn}
                          </span>

                          <span>${addon.price.toLocaleString("es-CO")}</span>
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>

              {/* Booking total */}
              <div className="mt-6 border-t border-neutral-200 pt-5">
                <p className="text-sm font-medium text-neutral-500">
                  {language === "es" ? "Total estimado" : "Estimated total"}
                </p>

                <p className="mt-1 text-3xl font-bold tracking-tight text-black">
                  ${confirmationTotal.toLocaleString("es-CO")}
                  <span className="ml-2 text-sm font-medium text-neutral-500">
                    COP
                  </span>
                </p>
              </div>
            </div>

            {/* Salon location and directions */}
            <div className="mt-8">
              {/* Location heading */}
              <div className="mb-5">
                <p className="text-xs font-medium uppercase tracking-[0.15em] text-[#1F5A43]">
                  {language === "es" ? "Ubicación" : "Location"}
                </p>

                <h3 className="mt-2 text-xl font-semibold tracking-tight text-black sm:text-2xl">
                  {language === "es"
                    ? "Te esperamos en TEFF"
                    : "We look forward to seeing you at TEFF"}
                </h3>

                <div className="mt-4 flex items-start gap-3 rounded-xl border border-neutral-200 bg-neutral-50 p-4">
                  <span aria-hidden="true" className="text-xl">
                    📍
                  </span>

                  <div>
                    <p className="font-semibold text-black">
                      TEFF Beauty Salon
                    </p>

                    <p className="mt-1 text-sm leading-6 text-neutral-600">
                      Cra. 43A #11-73, El Poblado, Medellín
                    </p>
                  </div>
                </div>
              </div>

              {/* Lightweight static map of TEFF's location */}
              {process.env.NEXT_PUBLIC_GOOGLE_MAPS_STATIC_API_KEY && (
                <a
                  href="https://maps.app.goo.gl/gWzsFDtvYW3TQ9Rd7"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={
                    language === "es"
                      ? "Ver ubicación de TEFF en Google Maps"
                      : "View TEFF's location on Google Maps"
                  }
                  className="mt-5 block overflow-hidden rounded-2xl border border-neutral-200"
                >
                  {/* Google serves the map directly with its attribution. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={
                      "https://maps.googleapis.com/maps/api/staticmap?" +
                      new URLSearchParams({
                        center: "6.212023,-75.5703099",
                        zoom: "16",
                        size: "600x360",
                        scale: "2",
                        maptype: "roadmap",
                        markers: "color:red|6.212023,-75.5703099",
                        key: process.env.NEXT_PUBLIC_GOOGLE_MAPS_STATIC_API_KEY,
                      }).toString()
                    }
                    alt={
                      language === "es"
                        ? "Mapa de ubicación de TEFF Beauty Salon"
                        : "Location map of TEFF Beauty Salon"
                    }
                    loading="lazy"
                    decoding="async"
                    width={600}
                    height={360}
                    className="aspect-5/3 w-full object-cover"
                  />
                </a>
              )}

              <a
                href="https://maps.app.goo.gl/gWzsFDtvYW3TQ9Rd7"
                target="_blank"
                rel="noopener noreferrer"
                className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-black px-5 py-4 font-semibold text-white transition hover:bg-neutral-800"
              >
                {language === "es"
                  ? "Cómo llegar con Google Maps ↗"
                  : "Get directions with Google Maps ↗"}
              </a>
            </div>

            {/* WhatsApp support after booking */}
            <a
              href={`https://wa.me/573505894026?text=${encodeURIComponent(
                language === "es"
                  ? "Hola, tengo una consulta sobre mi reserva en TEFF Beauty Salon."
                  : "Hello, I have a question about my booking at TEFF Beauty Salon.",
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-5 flex min-h-11 items-center justify-center gap-2 text-sm font-medium text-[#377A55] transition-colors hover:text-[#245C3C]"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-5 w-5"
              >
                <path d="M20.5 11.5a8.5 8.5 0 0 1-12.6 7.4L3 20l1.2-4.6A8.5 8.5 0 1 1 20.5 11.5Z" />
              </svg>

              {language === "es"
                ? "Consultar por WhatsApp"
                : "Ask us on WhatsApp"}
            </a>

            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-3 w-full rounded-2xl border border-neutral-300 bg-white px-5 py-4 font-semibold text-black transition hover:bg-neutral-100"
            >
              {language === "es"
                ? "Reservar otra cita"
                : "Book another appointment"}
            </button>
          </div>
        </div>
      )}

      {!bookingSuccess && (
        <div className="mx-auto max-w-2xl">
          {/* TEFF branding */}
          <div className="mb-8 flex flex-col items-start">
            <div className="font-serif text-4xl font-normal tracking-[0.3em] text-black sm:text-5xl">
              TEFF
            </div>
            <div className="mt-1 text-[9px] font-semibold uppercase tracking-[0.35em] text-black">
              BEAUTY SALON
            </div>
          </div>

          {/* Heading */}
          <h1
            ref={bookingStageRef}
            className="scroll-mt-6 text-3xl font-bold text-black"
          >
            {language === "es" ? "Reserva Tu Cita" : "Book Your Appointment"}
          </h1>

          {/* Customer booking progress */}
          <div
            className="mt-5"
            aria-label={
              language === "es"
                ? `Paso ${bookingProgressStep} de 3`
                : `Step ${bookingProgressStep} of 3`
            }
          >
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xs font-semibold text-[#1F5A43]">
                {language === "es"
                  ? `Paso ${bookingProgressStep} de 3`
                  : `Step ${bookingProgressStep} of 3`}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {[
                {
                  id: 1,
                  es: "Servicios",
                  en: "Services",
                },
                {
                  id: 2,
                  es: "Personaliza y agenda",
                  en: "Customize & Schedule",
                },
                {
                  id: 3,
                  es: "Confirmar",
                  en: "Confirm",
                },
              ].map((step) => (
                <div key={step.id} className="min-w-0">
                  <div
                    className={`h-1.5 rounded-full ${
                      bookingProgressStep >= step.id
                        ? "bg-[#1F5A43]"
                        : "bg-neutral-200"
                    }`}
                  />

                  <p
                    className={`mt-2 text-center text-[11px] leading-4 ${
                      bookingProgressStep === step.id
                        ? "font-semibold text-black"
                        : "text-neutral-500"
                    }`}
                  >
                    {language === "es" ? step.es : step.en}
                  </p>
                </div>
              ))}
            </div>
          </div>
          {!servicesConfirmed && (
            <p className="mt-2 text-neutral-600">
              {language === "es"
                ? "Selecciona los servicios que deseas reservar."
                : "Select the services you would like to book."}
            </p>
          )}

          {/* Hide booking forms during final appointment review */}
          {!isReviewing && (
            <>
              {/* Service Browser */}
              {!servicesConfirmed && (
                <>
                  {catalogStatus === "loading" && (
                    <p role="status" className="mt-4 text-sm text-neutral-500">
                      {language === "es"
                        ? "Cargando servicios..."
                        : "Loading services..."}
                    </p>
                  )}

                  {catalogStatus === "error" && (
                    <div role="alert" className="mt-4 rounded-xl bg-red-50 p-4">
                      <p className="text-sm text-red-700">
                        {language === "es"
                          ? "No pudimos cargar los servicios."
                          : "We couldn't load the services."}
                      </p>

                      <button
                        type="button"
                        onClick={() => window.location.reload()}
                        className="mt-2 text-sm font-semibold text-red-700 underline"
                      >
                        {language === "es" ? "Reintentar" : "Try again"}
                      </button>
                    </div>
                  )}
                  {selectedCategory === "EXPERIENCES" ? (
                    <BookingExperiences
                      language={language}
                      experiences={bookingExperiences}
                      selectedServiceIds={selectedServices}
                      rewardsAvailable={rewardsSignInAvailable}
                      onToggle={toggleExperience}
                      onBack={() => setSelectedCategory(null)}
                    />
                  ) : (
                    <>
                      {/* Service Category Selection */}
                      <div className="mt-8 grid grid-cols-2 gap-3 sm:gap-4">
                        {catalogStatus === "ready" &&
                          bookingExperiences.length > 0 && (
                            <ExperienceCategory
                              language={language}
                              onSelect={() => setSelectedCategory("EXPERIENCES")}
                            />
                          )}
                        {serviceCategories.map((category) => {
                          const isSelected = selectedCategory === category.id;

                          return (
                            <button
                              key={category.id}
                              type="button"
                              onClick={() => setSelectedCategory(category.id)}
                              aria-pressed={isSelected}
                              className={`group relative aspect-[1.15/1] overflow-hidden rounded-2xl border-2 text-left transition-all duration-200 sm:aspect-[1.6/1] ${
                                isSelected
                                  ? "border-[#1F5A43] ring-2 ring-[#1F5A43]/30"
                                  : "border-transparent hover:border-[#1F5A43]/50"
                              }`}
                            >
                              {/* Category photo */}
                              <Image
                                src={category.image}
                                alt=""
                                fill
                                sizes="(max-width: 640px) 50vw, 320px"
                                className="object-cover transition-transform duration-300 group-hover:scale-105"
                              />

                              {/* Gradient keeps text readable */}
                              <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/15 to-transparent" />

                              {/* Category name and description */}
                              <div className="absolute inset-x-0 bottom-0 pb-5 pl-3 pr-9 pt-3 text-white sm:pb-6 sm:pl-4 sm:pr-10">
                                <h2 className="text-base font-bold leading-tight sm:text-lg">
                                  {language === "es"
                                    ? category.nameEs
                                    : category.nameEn}
                                </h2>

                                <p className="mt-1 line-clamp-2 pr-5 text-[11px] leading-snug text-white/90 sm:text-xs">
                                  {language === "es"
                                    ? category.descriptionEs
                                    : category.descriptionEn}
                                </p>
                              </div>

                              {/* Directional indicator */}
                              <span
                                aria-hidden="true"
                                className="absolute bottom-3 right-3 flex h-6 w-6 items-center justify-center rounded-full bg-white/90 text-sm font-semibold text-black shadow-sm sm:bottom-4 sm:right-4"
                              >
                                →
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      {selectedCategory !== null && (
                        <div className="mt-8">
                          <h2 className="mb-4 text-xl font-semibold text-black">
                            {language === "es"
                              ? serviceCategories.find(
                                  (category) => category.id === selectedCategory,
                                )?.nameEs
                              : serviceCategories.find(
                                  (category) => category.id === selectedCategory,
                                )?.nameEn}
                          </h2>

                          <div className="space-y-3">
                            {services
                              .filter(
                                (service) => service.category === selectedCategory,
                              )
                              .sort(compareBookingServiceOrder)
                              .map((service) => {
                                const isSelected = selectedServices.includes(
                                  service.id,
                                );
                                const description = getBookingServiceDescription(service, language);

                                return (
                                  <button
                                    key={service.id}
                                    type="button"
                                    onClick={() => toggleService(service.id)}
                                    aria-pressed={isSelected}
                                    className={`w-full overflow-hidden rounded-2xl border text-left transition-colors ${
                                      isSelected
                                        ? "border-[#1F5A43] bg-[#EDF6F0]"
                                        : "border-neutral-200 bg-white hover:border-neutral-300"
                                    }`}
                                  >
                                    <div className="flex min-h-[112px] items-center gap-3 p-3 sm:gap-4">
                                      {/* Service photography */}
                                      {SERVICE_IMAGES[service.id] && (
                                        <Image
                                          src={SERVICE_IMAGES[service.id]}
                                          alt={
                                            language === "es"
                                              ? `Foto de ${service.nameEs}`
                                              : `Photo of ${service.nameEn}`
                                          }
                                          width={112}
                                          height={112}
                                          sizes="(max-width: 640px) 96px, 112px"
                                          className="h-24 w-24 shrink-0 rounded-xl object-cover sm:h-28 sm:w-28"
                                        />
                                      )}

                                      {/* Service details */}
                                      <div className="min-w-0 flex-1">
                                        <h3 className="text-base font-semibold leading-snug text-black sm:text-lg">
                                          {language === "es"
                                            ? service.nameEs
                                            : service.nameEn}
                                        </h3>
                                        {description && (
                                          <p className="mt-1 text-sm leading-snug text-neutral-600">
                                            {description}
                                          </p>
                                        )}

                                        <p className="mt-1 text-sm text-neutral-600">
                                          ${service.price.toLocaleString("es-CO")}{" "}
                                          COP
                                        </p>

                                        <div className="mt-1 flex items-center gap-1.5 text-sm text-neutral-500">
                                          <svg
                                            aria-hidden="true"
                                            className="h-4 w-4 shrink-0"
                                            viewBox="0 0 24 24"
                                            fill="none"
                                            stroke="currentColor"
                                            strokeWidth="1.8"
                                            strokeLinecap="round"
                                          >
                                            <circle cx="12" cy="12" r="9" />
                                            <path d="M12 7v5l3 2" />
                                          </svg>

                                          <span>
                                            {service.estimatedDuration} min
                                          </span>
                                        </div>
                                      </div>

                                      {/* Selection indicator */}
                                      <span
                                        aria-hidden="true"
                                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-lg ${
                                          isSelected
                                            ? "bg-[#1F5A43] text-white"
                                            : "bg-neutral-100 text-neutral-700"
                                        }`}
                                      >
                                        {isSelected ? "✓" : "›"}
                                      </span>
                                    </div>
                                  </button>
                                );
                              })}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </>
              )}

              {/* Appointment Configuration */}
              {servicesConfirmed && !scheduleStarted && (
                <div className="mt-8 overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm">
                  {/* Header */}
                  <div className="flex items-start justify-between gap-3 border-b border-neutral-100 px-5 py-5 sm:px-6">
                    <div className="min-w-0">
                      <p className="text-xs font-medium uppercase tracking-[0.15em] text-[#1F5A43]">
                        TEFF BEAUTY SALON
                      </p>

                      <h2 className="mt-1 text-xl font-semibold tracking-tight text-black">
                        {language === "es" ? "Tus servicios" : "Your Services"}
                      </h2>
                    </div>

                    <span className="shrink-0 rounded-full bg-[#EDF6F0] px-3 py-1.5 text-xs font-semibold text-[#174632]">
                      {selectedServices.length}{" "}
                      {language === "es"
                        ? selectedServices.length === 1
                          ? "servicio"
                          : "servicios"
                        : selectedServices.length === 1
                          ? "service"
                          : "services"}
                    </span>
                  </div>

                  {/* Selected services */}
                  <div className="px-5 py-5 sm:px-6">
                    <div className="space-y-4">
                      {selectedServiceDetails.map((service) => (
                        <div
                          key={service.id}
                          className="flex items-start justify-between gap-4"
                        >
                          <div className="flex min-w-0 items-start gap-3">
                            <span
                              aria-hidden="true"
                              className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#EDF6F0] text-xs font-bold text-[#1F5A43]"
                            >
                              ✓
                            </span>

                            <span className="text-sm font-medium leading-6 text-neutral-800">
                              {language === "es"
                                ? service.nameEs
                                : service.nameEn}
                            </span>
                          </div>

                          <span className="shrink-0 text-sm font-semibold leading-6 text-black">
                            ${service.price.toLocaleString("es-CO")}
                          </span>
                        </div>
                      ))}
                    </div>

                    {/* Services subtotal */}
                    <div className="mt-5 flex items-center justify-between gap-3 border-t border-neutral-200 pt-4">
                      <span className="text-sm text-neutral-600">
                        {language === "es"
                          ? "Subtotal servicios"
                          : "Services subtotal"}
                      </span>

                      <span className="text-lg font-bold text-black">
                        $
                        {selectedServiceDetails
                          .reduce((sum, service) => sum + service.price, 0)
                          .toLocaleString("es-CO")}{" "}
                        <span className="text-xs font-medium text-neutral-500">
                          COP
                        </span>
                      </span>
                    </div>

                    {/* Edit services */}
                    <button
                      type="button"
                      onClick={() => {
                        pendingStageScrollRef.current = true;
                        setServicesConfirmed(false);
                        setAddonsConfirmed(false);
                        setScheduleStarted(false);
                        setSelectedTime("");
                        setAvailability(null);
                        setShowSkipPhoneConfirmation(false);
                      }}
                      className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl border border-neutral-200 bg-white px-4 py-3 text-sm font-semibold text-neutral-800 transition-colors hover:border-[#1F5A43] hover:bg-[#EDF6F0]"
                    >
                      <span aria-hidden="true">✎</span>
                      {language === "es" ? "Editar servicios" : "Edit services"}
                    </button>
                  </div>
                </div>
              )}

              {servicesConfirmed &&
                !scheduleStarted &&
                availableAddons.length > 0 && (
                  <div className="mt-8">
                    <h2 className="text-xl font-semibold text-black">
                      {language === "es" ? "Complementos" : "Add-ons"}
                    </h2>

                    <p className="mt-1 text-sm text-neutral-600">
                      {language === "es"
                        ? "Selecciona cualquier complemento que desees agregar."
                        : "Select any add-ons you would like to include."}
                    </p>
                    {availableAddons.some((addon) => addon.id === 10 || addon.id === 11) && (
                      <p className="mt-2 text-xs leading-relaxed text-neutral-600">
                        {language === "es"
                          ? "Los retiros se reservan al precio regular. En recepción confirmamos si aplica una cortesía TEFF o TEFF Rewards."
                          : "Removals are booked at the regular price. Reception will confirm any eligible TEFF or TEFF Rewards courtesy."}
                      </p>
                    )}

                    <div className="mt-4 space-y-3">
                      {availableAddons.map((addon) => {
                        const compatibleServices =
                          selectedServiceDetails.filter((service) =>
                            serviceAddons.some(
                              (relation) =>
                                relation.addonId === addon.id &&
                                relation.serviceId === service.id,
                            ),
                          );

                        const isSelected = selectedAddons.some(
                          (selection) => selection.addonId === addon.id,
                        );

                        return (
                          <div
                            key={addon.id}
                            className={`overflow-hidden rounded-2xl border p-4 transition-colors sm:p-5 ${
                              isSelected
                                ? "border-[#1F5A43] bg-[#EDF6F0]"
                                : "border-neutral-200 bg-white"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                if (compatibleServices.length === 1) {
                                  toggleAddon(
                                    addon.id,
                                    compatibleServices[0].id,
                                  );
                                }
                              }}
                              className="w-full text-left"
                            >
                              <div className="flex items-center justify-between gap-3">
                                <h3 className="text-base font-semibold text-black sm:text-lg">
                                  {language === "es"
                                    ? addon.nameEs
                                    : addon.nameEn}
                                </h3>

                                <span
                                  aria-hidden="true"
                                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-base ${
                                    isSelected
                                      ? "bg-[#1F5A43] text-white"
                                      : "bg-neutral-100 text-neutral-500"
                                  }`}
                                >
                                  {isSelected ? "✓" : "+"}
                                </span>
                              </div>

                              <p className="mt-1 text-sm font-medium text-neutral-700">
                                +${addon.price.toLocaleString("es-CO")} COP
                              </p>

                              <div className="mt-1 flex items-center gap-1.5 text-sm text-neutral-500">
                                <svg
                                  aria-hidden="true"
                                  className="h-4 w-4 shrink-0 text-[#1F5A43]"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="1.8"
                                  strokeLinecap="round"
                                >
                                  <circle cx="12" cy="12" r="9" />
                                  <path d="M12 7v5l3 2" />
                                </svg>

                                <span>+{addon.estimatedDuration} min</span>
                              </div>
                            </button>

                            {compatibleServices.length > 1 && (
                              <div className="mt-3 border-t border-neutral-300 pt-3">
                                <p className="mb-2 text-sm font-medium text-neutral-700">
                                  {language === "es"
                                    ? "¿Para cuál servicio?"
                                    : "Which service is this for?"}
                                </p>

                                <div className="flex flex-wrap gap-2">
                                  {compatibleServices.map((service) => (
                                    <button
                                      key={service.id}
                                      type="button"
                                      onClick={() =>
                                        toggleAddon(addon.id, service.id)
                                      }
                                      className={`rounded-xl border px-4 py-2.5 text-sm font-medium transition-colors ${
                                        selectedAddons.some(
                                          (selection) =>
                                            selection.addonId === addon.id &&
                                            selection.serviceId === service.id,
                                        )
                                          ? "border-[#1F5A43] bg-[#1F5A43] text-white"
                                          : "border-neutral-200 bg-white text-neutral-700 hover:border-[#1F5A43]"
                                      }`}
                                    >
                                      {language === "es"
                                        ? service.nameEs
                                        : service.nameEn}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        pendingStageScrollRef.current = true;
                        setAddonsConfirmed(true);
                        setScheduleStarted(true);
                      }}
                      className="mt-6 flex w-full items-center justify-center gap-3 rounded-xl bg-black px-6 py-4 font-semibold text-white transition-colors hover:bg-neutral-800"
                    >
                      {language === "es"
                        ? selectedAddons.length > 0
                          ? "Continuar"
                          : "Continuar Sin Complementos"
                        : selectedAddons.length > 0
                          ? "Continue"
                          : "Continue without Add-Ons"}
                      <span aria-hidden="true">→</span>
                    </button>
                  </div>
                )}

              {/* Schedule Stage */}
              {isScheduleStage &&
                (scheduleStarted || availableAddons.length === 0) && (
                  <div className="mt-8">
                    <button
                      type="button"
                      onClick={() => {
                        pendingStageScrollRef.current = true;

                        if (availableAddons.length === 0) {
                          setServicesConfirmed(false);
                        }

                        setScheduleStarted(false);
                        setAddonsConfirmed(false);
                        setSelectedTime("");
                        setAvailability(null);
                        setShowSkipPhoneConfirmation(false);
                      }}
                      className="inline-flex items-center gap-2 rounded-xl border border-neutral-200 bg-white px-4 py-2.5 text-sm font-medium text-neutral-700 transition-colors hover:border-[#1F5A43] hover:bg-[#EDF6F0]"
                    >
                      <span aria-hidden="true">←</span>
                      {language === "es" ? "Volver" : "Back"}
                    </button>
                  </div>
                )}

              {/* Render Technician Options */}
              {isScheduleStage && (
                <div className="mt-6">
                  <h2 className="text-xl font-semibold tracking-tight text-black sm:text-2xl">
                    {language === "es"
                      ? "Elige quién te atenderá"
                      : "Choose your technician"}
                  </h2>

                  <div className="mt-5 space-y-6">
                    {/* All selected nail services share one customer-facing technician choice. */}
                    {selectedNailAssignments.length > 0 && (
                      <div className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
                        <h3 className="font-semibold text-black">
                          {language === "es"
                            ? "Servicios de uñas"
                            : "Nail services"}
                        </h3>

                        <p className="mt-1 text-sm text-neutral-500">
                          {selectedNailAssignments
                            .map(({ service }) =>
                              language === "es"
                                ? service.nameEs
                                : service.nameEn,
                            )
                            .join(" + ")}
                        </p>

                        {qualifiedNailEmployees.length === 0 ? (
                          <p className="mt-3 text-sm text-red-600">
                            {language === "es"
                              ? "No hay una técnica que realice todos los servicios de uñas seleccionados."
                              : "No technician performs all of the selected nail services."}
                          </p>
                        ) : qualifiedNailEmployees.length === 1 ? (
                          <p className="mt-3 text-sm text-neutral-600">
                            {language === "es"
                              ? `Asignada: ${qualifiedNailEmployees[0].name}`
                              : `Assigned: ${qualifiedNailEmployees[0].name}`}
                          </p>
                        ) : (
                          <div className="mt-3 space-y-3">
                            <button
                              type="button"
                              onClick={() => selectNailTechnician("any")}
                              className={`w-full rounded-xl border p-4 text-left transition-colors ${
                                selectedNailAssignments.every(
                                  ({ service }) =>
                                    selectedEmployeesByService[service.id] ===
                                    "any",
                                )
                                  ? "border-[#1F5A43] bg-[#EDF6F0]"
                                  : "border-neutral-200 bg-white hover:border-[#1F5A43]"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-3">
                                <span className="font-semibold text-black">
                                  {language === "es"
                                    ? "Cualquier Técnica — Recomendado"
                                    : "Any Technician — Recommended"}
                                </span>

                                {selectedNailAssignments.every(
                                  ({ service }) =>
                                    selectedEmployeesByService[service.id] ===
                                    "any",
                                ) && (
                                  <span
                                    aria-hidden="true"
                                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#1F5A43] text-sm font-bold text-white"
                                  >
                                    ✓
                                  </span>
                                )}
                              </div>
                            </button>

                            {qualifiedNailEmployees.map((employee) => (
                              <button
                                key={employee.id}
                                type="button"
                                onClick={() =>
                                  selectNailTechnician(employee.id)
                                }
                                className={`w-full rounded-xl border p-4 text-left transition-colors ${
                                  selectedNailAssignments.every(
                                    ({ service }) =>
                                      selectedEmployeesByService[service.id] ===
                                      employee.id,
                                  )
                                    ? "border-[#1F5A43] bg-[#EDF6F0]"
                                    : "border-neutral-200 bg-white hover:border-[#1F5A43]"
                                }`}
                              >
                                <div className="flex items-center justify-between gap-3">
                                  <span className="font-semibold text-black">
                                    {employee.name}
                                  </span>

                                  {selectedNailAssignments.every(
                                    ({ service }) =>
                                      selectedEmployeesByService[service.id] ===
                                      employee.id,
                                  ) && (
                                    <span
                                      aria-hidden="true"
                                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#1F5A43] text-sm font-bold text-white"
                                    >
                                      ✓
                                    </span>
                                  )}
                                </div>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Non-nail specialties keep their own technician assignment. */}
                    {serviceAssignments
                      .filter(({ service }) => service.category !== "NAILS")
                      .map(({ service, qualifiedEmployees }) => {
                        const selectedForService =
                          selectedEmployeesByService[service.id];

                        return (
                          <div
                            key={service.id}
                            className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm"
                          >
                            <h3 className="font-semibold text-black">
                              {language === "es"
                                ? service.nameEs
                                : service.nameEn}
                            </h3>

                            {qualifiedEmployees.length === 0 ? (
                              <p className="mt-3 text-sm text-red-600">
                                {language === "es"
                                  ? "No hay una técnica disponible para este servicio."
                                  : "No technician is available for this service."}
                              </p>
                            ) : qualifiedEmployees.length === 1 ? (
                              <p className="mt-3 text-sm text-neutral-600">
                                {language === "es"
                                  ? `Asignada: ${qualifiedEmployees[0].name}`
                                  : `Assigned: ${qualifiedEmployees[0].name}`}
                              </p>
                            ) : (
                              <div className="mt-3 space-y-3">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedEmployeesByService(
                                      (current) => ({
                                        ...current,
                                        [service.id]: "any",
                                      }),
                                    );
                                    setSelectedTime("");
                                  }}
                                  className={`w-full rounded-xl border p-4 text-left transition-colors ${
                                    selectedForService === "any"
                                      ? "border-[#1F5A43] bg-[#EDF6F0]"
                                      : "border-neutral-200 bg-white hover:border-[#1F5A43]"
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-3">
                                    <span className="font-semibold text-black">
                                      {language === "es"
                                        ? "Cualquier Técnica — Recomendado"
                                        : "Any Technician — Recommended"}
                                    </span>

                                    {selectedForService === "any" && (
                                      <span
                                        aria-hidden="true"
                                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#1F5A43] text-sm font-bold text-white"
                                      >
                                        ✓
                                      </span>
                                    )}
                                  </div>
                                </button>

                                {qualifiedEmployees.map((employee) => (
                                  <button
                                    key={employee.id}
                                    type="button"
                                    onClick={() => {
                                      setSelectedEmployeesByService(
                                        (current) => ({
                                          ...current,
                                          [service.id]: employee.id,
                                        }),
                                      );
                                      setSelectedTime("");
                                    }}
                                    className={`w-full rounded-xl border p-4 text-left transition-colors ${
                                      selectedForService === employee.id
                                        ? "border-[#1F5A43] bg-[#EDF6F0]"
                                        : "border-neutral-200 bg-white hover:border-[#1F5A43]"
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-3">
                                      <span className="font-semibold text-black">
                                        {employee.name}
                                      </span>

                                      {selectedForService === employee.id && (
                                        <span
                                          aria-hidden="true"
                                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#1F5A43] text-sm font-bold text-white"
                                        >
                                          ✓
                                        </span>
                                      )}
                                    </div>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                  </div>
                </div>
              )}

              {/* Date Selector */}
              {isScheduleStage &&
                (scheduleStarted || availableAddons.length === 0) &&
                allServicesHaveTechnicians && (
                  <div className="mt-8">
                    <h2 className="text-xl font-semibold text-black">
                      {language === "es" ? "Elige una fecha" : "Choose a date"}
                    </h2>

                    <input
                      type="date"
                      value={selectedDate}
                      onChange={(event) => {
                        setSelectedDate(event.target.value);
                        setSelectedTime("");
                        setAvailability(null);
                        setShowSkipPhoneConfirmation(false);
                      }}
                      aria-label={
                        language === "es"
                          ? "Fecha de la cita"
                          : "Appointment date"
                      }
                      className="mt-3 block w-full min-w-0 max-w-full rounded-xl border border-neutral-200 bg-white px-3 py-3 text-base font-medium text-black shadow-sm outline-none transition-colors focus:border-[#1F5A43] focus:ring-2 focus:ring-[#1F5A43]/20"
                    />
                  </div>
                )}

              {/* Temporary Available Time Slots */}
              {isScheduleStage &&
                (availableAddons.length === 0 || addonsConfirmed) &&
                allServicesHaveTechnicians &&
                selectedDate && (
                  <div className="mt-8">
                    <h2 className="text-xl font-semibold text-black">
                      {language === "es" ? "Elige una hora" : "Choose a time"}
                    </h2>
                    {!availabilityReady && !availabilityError && (
                      <p
                        role="status"
                        className="mt-3 text-sm text-neutral-500"
                      >
                        {language === "es"
                          ? "Consultando horarios disponibles..."
                          : "Checking available times..."}
                      </p>
                    )}

                    {availabilityError && (
                      <div
                        role="alert"
                        className="mt-3 rounded-xl bg-red-50 p-4"
                      >
                        <p className="text-sm text-red-700">
                          {language === "es"
                            ? "No pudimos consultar los horarios."
                            : "We couldn't load available times."}
                        </p>

                        <button
                          type="button"
                          onClick={() => {
                            setAvailability(null);
                            setSelectedTime("");
                            setAvailabilityRetry((current) => current + 1);
                          }}
                          className="mt-2 text-sm font-semibold text-red-700 underline"
                        >
                          {language === "es" ? "Reintentar" : "Try again"}
                        </button>
                      </div>
                    )}

                    {holidayHours && (
                      <p className="mt-3 text-sm font-medium text-neutral-700">
                        {holidayHours.closed
                          ? language === "es" ? "Cerrado por festivo." : "Closed for the holiday."
                          : language === "es" ? "Horario especial: 9:00 a.m. – 4:00 p.m. Todos los servicios deben finalizar antes del cierre." : "Special hours: 9:00 AM – 4:00 PM. All services must finish by closing."}
                      </p>
                    )}

                    {!holidayHours?.closed && availabilityReady && availableTimeSlots.length === 0 && (
                      <p className="mt-3 text-sm text-neutral-500">
                        {language === "es"
                          ? "No hay horarios disponibles. Elige otra fecha."
                          : "No available times. Please choose another date."}
                      </p>
                    )}

                    <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {availableTimeSlots.map((time) => {
                        const isSelected = selectedTime === time;

                        return (
                          <button
                            key={time}
                            type="button"
                            onClick={() => setSelectedTime(time)}
                            aria-pressed={isSelected}
                            className={`flex min-h-12 items-center justify-center gap-2 rounded-xl border px-3 py-3 text-sm font-semibold transition-colors ${
                              isSelected
                                ? "border-[#1F5A43] bg-[#EDF6F0] text-[#174632] ring-1 ring-[#1F5A43]/20"
                                : "border-neutral-200 bg-white text-neutral-700 hover:border-[#1F5A43]"
                            }`}
                          >
                            {formatTime(time)}

                            {isSelected && (
                              <span
                                aria-hidden="true"
                                className="text-[#1F5A43]"
                              >
                                ✓
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

              {/* Customer Information */}
              {hasSelectedAvailableTime && (
                <div className="mt-8 overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm">
                  {/* Customer information header */}
                  <div className="border-b border-neutral-100 px-5 py-5 sm:px-6">
                    <p className="text-xs font-medium uppercase tracking-[0.15em] text-[#1F5A43]">
                      TEFF BEAUTY SALON
                    </p>

                    <h2 className="mt-1 text-xl font-semibold tracking-tight text-black">
                      {language === "es" ? "Tus datos" : "Your information"}
                    </h2>

                    <p className="mt-1 text-sm text-neutral-500">
                      {language === "es"
                        ? "Completa tus datos para continuar con la reserva."
                        : "Enter your information to continue your booking."}
                    </p>
                  </div>

                  <div className="space-y-4 px-5 py-5 sm:px-6">
                    {rewardsSignInAvailable && !rewardsMember && (
                      <div className="rounded-xl border border-[#B7D1C0] bg-[#EDF6F0] p-4">
                        <p className="text-sm font-semibold text-[#1F5A43]">
                          {language === "es"
                            ? "¿Ya eres miembro de TEFF Rewards?"
                            : "Already a TEFF Rewards member?"}
                        </p>

                        <button
                          type="button"
                          aria-expanded={rewardsSignInOpen}
                          aria-controls="booking-rewards-sign-in"
                          onClick={() => setRewardsSignInOpen((open) => !open)}
                          className="mt-1 min-h-11 text-left text-sm font-semibold text-[#1F5A43] underline underline-offset-4"
                        >
                          {rewardsSignInOpen
                            ? language === "es"
                              ? "Cerrar inicio de sesión"
                              : "Close sign-in"
                            : language === "es"
                              ? "Ingresar y usar mis datos"
                              : "Sign in and use my details"}
                        </button>

                        <div id="booking-rewards-sign-in">
                          {rewardsSignInOpen && (
                            <RewardsAuthForm
                              onAuthenticated={async () => {
                                const loaded =
                                  await refreshRewardsBookingProfile(
                                    undefined,
                                    true,
                                  );

                                if (!loaded) {
                                  throw new Error(
                                    language === "es"
                                      ? "No pudimos cargar tus datos. Puedes ingresarlos manualmente."
                                      : "We couldn't load your details. You can enter them manually.",
                                  );
                                }

                                setRewardsSignInOpen(false);
                              }}
                            />
                          )}
                        </div>
                      </div>
                    )}
                    {rewardsMember &&
                      !noPhone &&
                      normalizedCustomerPhone === rewardsMember.phone && (
                        <p
                          role="status"
                          className="rounded-xl border border-[#B7D1C0] bg-[#EDF6F0] p-4 text-sm font-semibold text-[#1F5A43]"
                        >
                          {language === "es"
                            ? "Reservando como miembro de TEFF Rewards"
                            : "Booking as a TEFF Rewards member"}
                        </p>
                      )}
                    <div>
                      <label
                        htmlFor="booking-customer-name"
                        className="mb-2 block text-sm font-medium text-neutral-700"
                      >
                        {language === "es" ? "Nombre completo" : "Full name"}
                      </label>

                      <input
                        id="booking-customer-name"
                        type="text"
                        autoComplete="name"
                        value={customerName}
                        onChange={(event) =>
                          setCustomerName(event.target.value)
                        }
                        placeholder={
                          language === "es"
                            ? "Escribe tu nombre"
                            : "Enter your name"
                        }
                        className="w-full rounded-xl border border-neutral-200 bg-white px-4 py-3.5 text-base text-black outline-none transition-colors placeholder:text-neutral-400 focus:border-[#1F5A43] focus:ring-2 focus:ring-[#1F5A43]/20"
                      />
                    </div>

                    {/* Shared international phone input. */}
                    <div>
                      <label
                        htmlFor="booking-customer-phone"
                        className="mb-2 block text-sm font-medium text-neutral-700"
                      >
                        {language === "es"
                          ? "Teléfono / WhatsApp"
                          : "Phone / WhatsApp"}
                      </label>

                      {PhoneInput ? (
                        <PhoneInput
                          id="booking-customer-phone"
                          value={customerPhone}
                          country={phoneCountry}
                          language={language}
                          disabled={isSubmitting}
                          onCountryChange={(country) => {
                            bookingPhoneEditedRef.current = true;
                            setPhoneCountry(country);
                            setWhatsappConsent(false);
                            setAppointmentWhatsappConsent(false);
                          }}
                          onChange={(value) => {
                            bookingPhoneEditedRef.current = true;
                            setCustomerPhone(value);
                            setWhatsappConsent(false);
                            setAppointmentWhatsappConsent(false);
                            setNoPhone(false);
                            setShowSkipPhoneConfirmation(false);
                            setBookingError("");
                          }}
                        />
                      ) : phoneSupportError ? (
                        <div role="alert" className="space-y-2">
                          <p className="text-sm text-red-700">
                            {language === "es"
                              ? "No pudimos cargar la validación del teléfono."
                              : "We couldn't load phone validation."}
                          </p>
                          <button
                            type="button"
                            className="text-sm font-semibold text-[#1F5A43] underline"
                            onClick={() => {
                              setPhoneSupportError(false);
                              setPhoneSupportRetry((current) => current + 1);
                            }}
                          >
                            {language === "es" ? "Reintentar" : "Try again"}
                          </button>
                        </div>
                      ) : (
                        <BookingSectionLoading />
                      )}
                    </div>

                    <input
                      type="email"
                      value={customerEmail}
                      onChange={(event) => setCustomerEmail(event.target.value)}
                      placeholder={
                        language === "es"
                          ? "Correo electrónico (opcional)"
                          : "Email (optional)"
                      }
                      className="w-full rounded-xl border border-neutral-200 bg-white px-4 py-3.5 text-base text-black outline-none transition-colors placeholder:text-neutral-400 focus:border-[#1F5A43] focus:ring-2 focus:ring-[#1F5A43]/20"
                    />

                    {canAttachDesign && (
                      <div className="space-y-3">
                        <BookingDesignPhoto
                          language={language}
                          photo={designPhoto}
                          onChange={setDesignPhoto}
                          onProcessingChange={setIsProcessingPhoto}
                          disabled={isSubmitting}
                        />

                        {photoRequiresPhone && (
                          <p
                            role="status"
                            className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800"
                          >
                            {language === "es"
                              ? "Para adjuntar una foto, ingresa un número de teléfono válido o quita la foto para continuar sin número."
                              : "To attach a photo, enter a valid phone number or remove the photo to continue without one."}
                          </p>
                        )}
                      </div>
                    )}

                    <textarea
                      value={customerNotes}
                      onChange={(event) => setCustomerNotes(event.target.value)}
                      placeholder={
                        language === "es"
                          ? "Notas para el salon (opcional)"
                          : "Notes for the salon (optional)"
                      }
                      className="min-h-28 w-full resize-y rounded-xl border border-neutral-200 bg-white px-4 py-3.5 text-base text-black outline-none transition-colors placeholder:text-neutral-400 focus:border-[#1F5A43] focus:ring-2 focus:ring-[#1F5A43]/20"
                    />
                  </div>
                </div>
              )}

              {/* Continue Button */}
              {hasSelectedAvailableTime && !isReviewing && (
                <button
                  type="button"
                  onClick={() => {
                    if (!phoneSupport) return;

                    if (!customerPhone.trim()) {
                      setShowSkipPhoneConfirmation(true);
                      return;
                    }

                    if (!normalizedCustomerPhone) {
                      return;
                    }

                    setNoPhone(false);
                    setShowSkipPhoneConfirmation(false);
                    pendingStageScrollRef.current = true;
                    setIsReviewing(true);
                  }}
                  disabled={
                    !phoneSupport ||
                    isProcessingPhoto ||
                    photoRequiresPhone ||
                    !customerName.trim() ||
                    (customerPhone.trim() !== "" &&
                      normalizedCustomerPhone === null)
                  }
                  className={`mt-6 flex w-full items-center justify-center gap-3 rounded-xl px-6 py-4 font-semibold transition-colors ${
                    phoneSupport &&
                    !isProcessingPhoto &&
                    !photoRequiresPhone &&
                    customerName.trim() &&
                    (customerPhone.trim() === "" ||
                      normalizedCustomerPhone !== null)
                      ? "bg-black text-white hover:bg-neutral-800"
                      : "cursor-not-allowed bg-neutral-200 text-neutral-400"
                  }`}
                >
                  {language === "es" ? "Revisar cita" : "Review Appointment"}
                  <span aria-hidden="true">→</span>
                </button>
              )}

              {/* Confirmation before continuing without a phone number */}
              {hasSelectedAvailableTime &&
                !isReviewing &&
                !isProcessingPhoto &&
                !photoRequiresPhone &&
                showSkipPhoneConfirmation && (
                  <div
                    role="alertdialog"
                    aria-modal="false"
                    aria-labelledby="skip-phone-title"
                    aria-describedby="skip-phone-description"
                    className="mt-4 rounded-2xl border border-[#1F5A43]/40 bg-white p-5 shadow-sm"
                  >
                    <h3
                      id="skip-phone-title"
                      className="text-lg font-semibold text-black"
                    >
                      {language === "es"
                        ? "¿Continuar sin número de teléfono?"
                        : "Continue without a phone number?"}
                    </h3>

                    <p
                      id="skip-phone-description"
                      className="mt-3 text-sm leading-6 text-neutral-600"
                    >
                      {language === "es"
                        ? "Sin tu número, no podremos contactarte por WhatsApp para informarte sobre cambios o novedades de tu cita."
                        : "Without your phone number, we won't be able to contact you on WhatsApp about changes or updates to your appointment."}
                    </p>

                    <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                      <button
                        type="button"
                        onClick={() => {
                          setShowSkipPhoneConfirmation(false);
                          setNoPhone(false);
                        }}
                        className="flex-1 rounded-xl bg-black px-4 py-3 text-sm font-semibold text-white"
                      >
                        {language === "es"
                          ? "Agregar número"
                          : "Add phone number"}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setNoPhone(true);
                          setCustomerPhone("");
                          setShowSkipPhoneConfirmation(false);
                          pendingStageScrollRef.current = true;
                          setIsReviewing(true);
                        }}
                        className="flex-1 rounded-xl border border-neutral-300 bg-white px-4 py-3 text-sm font-semibold text-black hover:bg-neutral-50"
                      >
                        {language === "es"
                          ? "Continuar sin teléfono"
                          : "Continue without phone"}
                      </button>
                    </div>
                  </div>
                )}
            </>
          )}

          {/* Review Appointment */}
          {isReviewing && (
            <div className="mt-8 overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm">
              {/* Review header */}
              <div className="border-b border-neutral-100 px-5 py-5 sm:px-6">
                <p className="text-xs font-medium uppercase tracking-[0.15em] text-[#1F5A43]">
                  TEFF BEAUTY SALON
                </p>

                <h2 className="mt-1 text-xl font-semibold tracking-tight text-black">
                  {language === "es"
                    ? "Revisa tu cita"
                    : "Review Your Appointment"}
                </h2>

                <p className="mt-1 text-sm text-neutral-500">
                  {language === "es"
                    ? "Verifica los detalles antes de confirmar tu reserva."
                    : "Check your appointment details before confirming."}
                </p>
              </div>

              <div className="space-y-5 px-5 py-5 sm:px-6">
                <div className="rounded-xl bg-neutral-50 p-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">
                    {language === "es" ? "Cliente" : "Customer"}
                  </p>

                  <p className="mt-2 text-base font-semibold text-black">
                    {customerName}
                  </p>

                  <p className="mt-1 text-sm text-neutral-600">
                    {displayCustomerPhone}
                  </p>
                </div>

                <div>
                  <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-neutral-500">
                    {language === "es" ? "Servicios" : "Services"}
                  </h3>

                  <div className="space-y-3">
                    {selectedServiceDetails.map((service) => (
                      <div
                        key={service.id}
                        className="flex items-start justify-between gap-3"
                      >
                        <div className="flex min-w-0 items-start gap-2">
                          <span
                            aria-hidden="true"
                            className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#EDF6F0] text-xs font-bold text-[#1F5A43]"
                          >
                            ✓
                          </span>

                          <span className="text-sm font-medium leading-6 text-neutral-800">
                            {language === "es"
                              ? service.nameEs
                              : service.nameEn}
                          </span>
                        </div>

                        <span className="shrink-0 text-sm font-semibold leading-6 text-black">
                          ${service.price.toLocaleString("es-CO")}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {selectedAddonDetails.length > 0 && (
                  <div>
                    <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-neutral-500">
                      {language === "es" ? "Complementos" : "Add-ons"}
                    </h3>

                    <div className="space-y-3">
                      {selectedAddonDetails.map((addon) => {
                        const assignedService = selectedServiceDetails.find(
                          (service) => service.id === addon.serviceId,
                        );

                        return (
                          <div
                            key={`${addon.id}-${addon.serviceId}`}
                            className="flex items-start justify-between gap-3"
                          >
                            <div className="flex min-w-0 items-start gap-2">
                              <span
                                aria-hidden="true"
                                className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#EDF6F0] text-xs font-bold text-[#1F5A43]"
                              >
                                ✓
                              </span>

                              <div className="min-w-0">
                                <p className="text-sm font-medium leading-6 text-neutral-800">
                                  {language === "es"
                                    ? addon.nameEs
                                    : addon.nameEn}
                                </p>

                                {assignedService && (
                                  <p className="text-xs text-neutral-500">
                                    {language === "es" ? "Para: " : "For: "}
                                    {language === "es"
                                      ? assignedService.nameEs
                                      : assignedService.nameEn}
                                  </p>
                                )}
                              </div>
                            </div>

                            <span className="shrink-0 text-sm font-semibold leading-6 text-black">
                              +${addon.price.toLocaleString("es-CO")}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Technician assignments for each selected service */}
                <div>
                  <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-neutral-500">
                    {language === "es"
                      ? "Técnicas para tus servicios"
                      : "Technicians for your services"}
                  </h3>

                  <div className="space-y-3">
                    {serviceAssignments.map(({ service }) => {
                      const employeeChoice =
                        selectedEmployeesByService[service.id];

                      const technician =
                        typeof employeeChoice === "number"
                          ? employees.find(
                              (employee) => employee.id === employeeChoice,
                            )
                          : null;

                      const technicianName =
                        employeeChoice === "any"
                          ? language === "es"
                            ? "Cualquier técnica"
                            : "Any Technician"
                          : (technician?.name ??
                            (language === "es"
                              ? "Pendiente de asignación"
                              : "Pending assignment"));

                      return (
                        <div
                          key={service.id}
                          className="flex items-start justify-between gap-3"
                        >
                          <span className="min-w-0 text-sm text-neutral-600">
                            {language === "es"
                              ? service.nameEs
                              : service.nameEn}
                          </span>

                          <span className="text-right text-sm font-semibold text-black">
                            {technicianName}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <p className="text-sm text-neutral-500">
                    {language === "es" ? "Fecha y Hora" : "Date and Time"}
                  </p>

                  <p className="font-semibold text-black">
                    {formatDate(selectedDate)} · {formatTime(selectedTime)}
                  </p>
                </div>

                {/* Estimated total and duration */}
                <div className="border-t border-neutral-200 pt-5">
                  <p className="text-sm font-medium text-neutral-500">
                    {language === "es" ? "Total estimado" : "Estimated total"}
                  </p>

                  <p className="mt-1 text-3xl font-bold tracking-tight text-black">
                    ${totalPrice.toLocaleString("es-CO")}
                    <span className="ml-2 text-sm font-medium text-neutral-500">
                      COP
                    </span>
                  </p>

                  <div className="mt-4 flex items-center gap-2 text-sm text-neutral-600">
                    <svg
                      aria-hidden="true"
                      className="h-4 w-4 shrink-0 text-[#1F5A43]"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    >
                      <circle cx="12" cy="12" r="9" />
                      <path d="M12 7v5l3 2" />
                    </svg>

                    <span>
                      {language === "es"
                        ? "Duración estimada:"
                        : "Estimated duration:"}{" "}
                      <span className="font-semibold text-neutral-800">
                        {totalDuration} min
                      </span>
                    </span>
                  </div>
                </div>
              </div>

              {bookingRewardsMember &&
                appointmentWhatsappPreference !== null && (
                  <p className="mx-5 mb-4 rounded-xl bg-[#EDF6F0] p-4 text-sm text-[#1F5A43] sm:mx-6">
                    {appointmentWhatsappPreference
                      ? language === "es"
                        ? "Recibirás actualizaciones de tu cita por WhatsApp."
                        : "You’ll receive appointment updates on WhatsApp."
                      : language === "es"
                        ? "Tienes desactivadas las actualizaciones de citas por WhatsApp."
                        : "WhatsApp appointment updates are turned off."}
                  </p>
                )}

              {!noPhone &&
                normalizedCustomerPhone &&
                appointmentWhatsappPreference === null && (
                  <label className="mx-5 mb-4 flex cursor-pointer items-start gap-3 rounded-xl border border-[#B7D1C0] bg-[#EDF6F0] p-4 focus-within:ring-2 focus-within:ring-[#1F5A43] sm:mx-6">
                    <input
                      type="checkbox"
                      checked={
                        bookingRewardsMember
                          ? appointmentWhatsappConsent
                          : whatsappConsent
                      }
                      disabled={isSubmitting}
                      onChange={(event) => {
                        if (bookingRewardsMember) {
                          setAppointmentWhatsappConsent(event.target.checked);
                        } else {
                          setWhatsappConsent(event.target.checked);
                        }
                      }}
                      className="mt-0.5 h-5 w-5 shrink-0 accent-[#1F5A43]"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-baseline justify-between gap-2 font-semibold text-[#1F5A43]">
                        {language === "es"
                          ? "Actualizaciones por WhatsApp"
                          : "WhatsApp updates"}
                        <span className="text-xs font-medium">
                          {language === "es" ? "Opcional" : "Optional"}
                        </span>
                      </span>
                      <span className="mt-1 block text-sm text-neutral-700">
                        {bookingRewardsMember
                          ? language === "es"
                            ? "Quiero recibir confirmaciones, recordatorios, cambios y cancelaciones de esta cita y de mis próximas reservas en línea. Puedes cambiar esta preferencia en TEFF Rewards."
                            : "I’d like to receive confirmations, reminders, changes, and cancellations for this appointment and future online bookings. You can change this in TEFF Rewards."
                          : language === "es"
                            ? "Quiero recibir la confirmación, los recordatorios y los cambios o cancelaciones de esta cita."
                            : "I’d like to receive confirmation, reminders, and updates about changes or cancellations for this appointment."}
                      </span>
                    </span>
                  </label>
                )}
              {canAttachDesign && designPhoto && (
                <div className="mx-5 mb-4 flex items-center gap-3 rounded-xl border border-[#DCE8E0] bg-[#F7FAF8] px-4 py-3 sm:mx-6">
                  <span
                    aria-hidden="true"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#1F5A43] text-sm font-bold text-white"
                  >
                    ✓
                  </span>

                  <p className="text-sm font-semibold text-[#1F5A43]">
                    {language === "es"
                      ? "Foto de referencia adjunta"
                      : "Reference photo attached"}
                  </p>
                </div>
              )}

              <p className="mx-5 mb-4 text-xs leading-relaxed text-neutral-500 sm:mx-6">
                {language === "es"
                  ? "Al confirmar, autorizas el uso del origen de tu reserva para fines estadísticos. "
                  : "By confirming, you authorize the use of your booking source for analytics. "}
                <a
                  href="/privacidad#origen-reserva"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-2 hover:text-neutral-800"
                >
                  {language === "es"
                    ? "política de privacidad"
                    : "privacy policy"}
                </a>
                .
              </p>

              {/* Add Edit and Confirm Buttons */}
              <div className="mx-5 mb-5 flex flex-col gap-3 sm:mx-6 sm:flex-row">
                <button
                  onClick={() => {
                    pendingStageScrollRef.current = true;
                    setIsReviewing(false);
                  }}
                  className="min-h-12 flex-1 rounded-xl border border-neutral-200 bg-white px-4 py-3 font-semibold text-neutral-800 transition-colors hover:border-[#1F5A43] hover:bg-[#EDF6F0]"
                >
                  {language === "es" ? "Editar" : "Edit"}
                </button>

                <button
                  onClick={handleConfirmBooking}
                  disabled={
                    isSubmitting || isProcessingPhoto || photoRequiresPhone
                  }
                  className="min-h-12 flex-1 rounded-xl bg-black px-4 py-3 font-semibold text-white transition-colors hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isSubmitting
                    ? language === "es"
                      ? "Confirmando..."
                      : "Confirming..."
                    : language === "es"
                      ? "Confirmar cita"
                      : "Confirm Appointment"}
                </button>
              </div>

              {/* Display booking errors below the action buttons */}
              {bookingError && (
                <div
                  role="alert"
                  className="mx-5 mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 sm:mx-6"
                >
                  {bookingError}
                </div>
              )}
            </div>
          )}

          {/* Service Selection Summary */}
          {selectedServices.length > 0 && !servicesConfirmed && (
            <div className="mt-8 overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm">
              {/* Summary heading */}
              <div className="border-b border-neutral-100 px-5 py-5 sm:px-6">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-[0.15em] text-[#1F5A43]">
                      TEFF BEAUTY SALON
                    </p>

                    <h2 className="mt-1 text-xl font-semibold tracking-tight text-black">
                      {language === "es" ? "Tu Selección" : "Your Selection"}
                    </h2>
                  </div>

                  <span className="shrink-0 rounded-full bg-[#EDF6F0] px-3 py-1.5 text-xs font-semibold text-[#174632]">
                    {selectedServices.length}{" "}
                    {language === "es"
                      ? selectedServices.length === 1
                        ? "servicio"
                        : "servicios"
                      : selectedServices.length === 1
                        ? "service"
                        : "services"}
                  </span>
                </div>
              </div>

              {/* Selected services */}
              <div className="px-5 py-5 sm:px-6">
                <div className="space-y-4">
                  {selectedServiceDetails.map((service) => (
                    <div
                      key={service.id}
                      className="flex items-start justify-between gap-4"
                    >
                      <div className="flex min-w-0 items-start gap-3">
                        <span
                          aria-hidden="true"
                          className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#EDF6F0] text-xs font-bold text-[#1F5A43]"
                        >
                          ✓
                        </span>

                        <span className="text-sm font-medium leading-6 text-neutral-800">
                          {language === "es" ? service.nameEs : service.nameEn}
                        </span>
                      </div>

                      <span className="shrink-0 text-sm font-semibold leading-6 text-black">
                        ${service.price.toLocaleString("es-CO")}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Estimated total */}
                <div className="mt-6 border-t border-neutral-200 pt-5">
                  <p className="text-sm font-medium text-neutral-500">
                    {language === "es" ? "Total estimado" : "Estimated total"}
                  </p>

                  <p className="mt-1 text-3xl font-bold tracking-tight text-black">
                    ${totalPrice.toLocaleString("es-CO")}
                    <span className="ml-2 text-sm font-medium text-neutral-500">
                      COP
                    </span>
                  </p>

                  {/* Estimated duration */}
                  <div className="mt-4 flex items-center gap-2 text-sm text-neutral-600">
                    <svg
                      aria-hidden="true"
                      className="h-4 w-4 shrink-0 text-[#1F5A43]"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    >
                      <circle cx="12" cy="12" r="9" />
                      <path d="M12 7v5l3 2" />
                    </svg>

                    <span>
                      {language === "es"
                        ? "Duración estimada:"
                        : "Estimated duration:"}{" "}
                      <span className="font-semibold text-neutral-800">
                        {totalDuration} min
                      </span>
                    </span>
                  </div>
                </div>

                {/* Continue to appointment configuration */}
                <button
                  type="button"
                  onClick={() => {
                    pendingStageScrollRef.current = true;
                    setServicesConfirmed(true);
                  }}
                  className="mt-6 flex w-full items-center justify-center gap-3 rounded-xl bg-black px-6 py-4 font-semibold text-white transition-colors hover:bg-neutral-800"
                >
                  {language === "es" ? "Continuar" : "Continue"}
                  <span aria-hidden="true">→</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Minimal booking help */}
      {!bookingSuccess && (
        <div className="mx-auto mt-8 max-w-2xl text-center">
          <a
            href={`https://wa.me/573505894026?text=${encodeURIComponent(
              language === "es"
                ? "Hola, necesito ayuda para reservar una cita en TEFF Beauty Salon."
                : "Hello, I need help booking an appointment at TEFF Beauty Salon.",
            )}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center justify-center gap-2 text-sm font-medium text-[#377A55] transition-colors hover:text-[#245C3C]"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-5 w-5"
            >
              <path d="M20.5 11.5a8.5 8.5 0 0 1-12.6 7.4L3 20l1.2-4.6A8.5 8.5 0 1 1 20.5 11.5Z" />
            </svg>

            {language === "es"
              ? "¿Necesitas ayuda? Escríbenos"
              : "Need help? Message us"}
          </a>
        </div>
      )}

      {/* Instagram footer */}
      <footer className="mx-auto mt-10 w-full max-w-2xl border-t border-neutral-200 px-4 pt-8 text-center">
        <p className="text-sm text-neutral-500">
          {language === "es"
            ? "Más inspiración para tu próxima visita"
            : "More inspiration for your next visit"}
        </p>

        <a
          href="https://www.instagram.com/teffbeautysalon/"
          target="_blank"
          rel="noopener noreferrer"
          className="mt-5 inline-flex min-h-11 items-center justify-center gap-2 text-sm font-medium text-neutral-700 transition-colors hover:text-[#1F5A43]"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-5 w-5"
          >
            <rect x="2.5" y="2.5" width="19" height="19" rx="5" />
            <circle cx="12" cy="12" r="4" />
            <circle
              cx="17.5"
              cy="6.5"
              r="1"
              fill="currentColor"
              stroke="none"
            />
          </svg>
          @teffbeautysalon
        </a>

        <p className="mt-5 text-xs text-neutral-400">
          © 2026 TEFF Beauty Salon · Medellín
        </p>
      </footer>
    </main>
  );
}
