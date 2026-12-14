export const MAX_BOOKING_DESIGN_PHOTO_BYTES = 3_000_000;

export function supportsBookingDesignPhoto(service: {
  category: string;
  nameEs: string;
  nameEn: string;
}): boolean {
  if (service.category === "NAILS") return true;
  if (service.category === "LASHES") return true;

  if (service.category === "BROWS") {
    const name = `${service.nameEs} ${service.nameEn}`
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();

    return /\b(cejas?|brows?|eyebrows?|henna|laminado|lamination)\b/.test(name);
  }

  return false;
}

export function getBookingDesignPhotoType(bytes: Uint8Array) {
  const matches = (signature: number[], offset = 0) =>
    signature.every((byte, index) => bytes[offset + index] === byte);

  if (matches([0xff, 0xd8, 0xff])) {
    return { mimeType: "image/jpeg", extension: "jpg" };
  }
  if (matches([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { mimeType: "image/png", extension: "png" };
  }
  if (
    matches([0x52, 0x49, 0x46, 0x46]) &&
    matches([0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return { mimeType: "image/webp", extension: "webp" };
  }
  return null;
}
