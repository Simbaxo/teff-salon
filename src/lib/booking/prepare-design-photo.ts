import { MAX_BOOKING_DESIGN_PHOTO_BYTES } from "./design-photo";

export const MAX_ORIGINAL_DESIGN_PHOTO_BYTES = 20_000_000;

const MAX_DIMENSION = 1600;

const SUPPORTED_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

export async function prepareDesignPhoto(file: File): Promise<File> {
  if (!file.size || file.size > MAX_ORIGINAL_DESIGN_PHOTO_BYTES) {
    throw new Error("PHOTO_SIZE");
  }

  if (
    !SUPPORTED_TYPES.has(file.type.toLowerCase()) &&
    !(file.type === "" && /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name))
  ) {
    throw new Error("PHOTO_FORMAT");
  }

  const sourceUrl = URL.createObjectURL(file);

  try {
    const image = new Image();
    image.src = sourceUrl;

    try {
      await image.decode();
    } catch {
      throw new Error("PHOTO_DECODE");
    }

    if (!image.naturalWidth || !image.naturalHeight) {
      throw new Error("PHOTO_DECODE");
    }

    const scale = Math.min(
      1,
      MAX_DIMENSION / Math.max(image.naturalWidth, image.naturalHeight),
    );

    const canvas = document.createElement("canvas");

    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));

    const context = canvas.getContext("2d");

    if (!context) {
      throw new Error("PHOTO_PROCESSING");
    }

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";

    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);

    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    for (const quality of [0.9, 0.82, 0.72, 0.6]) {
      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, "image/jpeg", quality);
      });

      if (
        blob &&
        blob.size > 0 &&
        blob.size <= MAX_BOOKING_DESIGN_PHOTO_BYTES
      ) {
        return new File([blob], "teff-design.jpg", {
          type: "image/jpeg",
          lastModified: Date.now(),
        });
      }
    }

    throw new Error("PHOTO_COMPRESSION");
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}
