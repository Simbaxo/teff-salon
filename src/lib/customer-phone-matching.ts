import { normalizeInternationalPhone } from "@/lib/international-phone";
import { normalizePhoneNumber } from "@/lib/phone";

// Recognize supported legacy formats without modifying stored numbers.
export function getCustomerPhoneVariants(phone: string): string[] {
  const normalized = normalizeInternationalPhone(phone);

  if (!normalized) return [];

  const digits = normalized.replace(/\D/g, "");

  const variants = new Set([normalized, digits, `00${digits}`]);

  // Support Colombian customers registered before country codes.
  if (digits.startsWith("57") && digits.length === 12) {
    variants.add(digits.slice(2));
  }

  return [...variants];
}

// Confirm that a stored number matches the requested number.
export function matchesCustomerPhone(
  storedPhone: string | null,
  requestedPhone: string,
): boolean {
  if (!storedPhone) return false;

  const normalized = normalizeInternationalPhone(requestedPhone);

  if (!normalized) return false;

  return (
    normalizeInternationalPhone(storedPhone) === normalized ||
    normalizePhoneNumber(storedPhone) === normalized ||
    getCustomerPhoneVariants(normalized).includes(storedPhone)
  );
}
