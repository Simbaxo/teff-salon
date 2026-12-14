import {
  groupCustomerVisits,
  type VisitAppointment,
} from "@/lib/customers/group-customer-visits";
export function countCustomerVisits<
  T extends VisitAppointment & { customer: { id: number } },
>(appointments: T[]) {
  const history = new Map<number, T[]>();

  for (const appointment of appointments) {
    if (appointment.status !== "COMPLETED") continue;

    const customerId = appointment.customer.id;
    const visits = history.get(customerId) ?? [];

    visits.push(appointment);
    history.set(customerId, visits);
  }

  const counts = new Map<number, number>();

  for (const [customerId, visits] of history) {
    counts.set(customerId, groupCustomerVisits(visits).length);
  }

  return counts;
}
export function reservationMatcher(search: string) {
  function normalizeSearch(value: string) {
    return value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  }

  const normalizedSearch = normalizeSearch(search);
  const searchDigits = search.replace(/\D/g, "");

  return (appointment: {
    bookingId: number | null;
    customer: { name: string; phone: string | null };
  }) => {
    if (!normalizedSearch) {
      return true;
    }

    const customerName = normalizeSearch(appointment.customer.name);

    const phone = (appointment.customer.phone ?? "").replace(/\D/g, "");

    const bookingNumber = appointment.bookingId?.toString() ?? "";

    const isPhoneSearch = /^[+\d\s().-]+$/.test(search.trim());

    return (
      customerName.includes(normalizedSearch) ||
      (isPhoneSearch &&
        searchDigits.length > 0 &&
        phone.includes(searchDigits)) ||
      (bookingNumber !== "" &&
        bookingNumber === normalizedSearch.replace(/^#/, ""))
    );
  };
}
