import sharp, { type OverlayOptions } from "sharp";
import path from "node:path";

import type { LoyaltyWalletContent } from "../wallet-content";

const COLORS = {
  background: "#254F3B",
  gold: "#E8D3A0",
  muted: "#829986",
  dark: "#193C2D",
} as const;

const STRIP_WIDTH = 375;
const STRIP_HEIGHT = 144;

const MAX_VISUAL_STAMPS = 5;

const BRAND_DIRECTORY = path.join(process.cwd(), "public", "images", "brand");

type ArtworkScale = 1 | 2 | 3;

async function createStampEmblem(
  filled: boolean,
  size: number,
): Promise<Buffer> {
  const source = path.join(
    BRAND_DIRECTORY,
    filled ? "teff-emblem.png" : "teff-emblem-gold.png",
  );

  return sharp(source)
    .resize(size, size, {
      fit: "contain",
      background: {
        r: 0,
        g: 0,
        b: 0,
        alpha: 0,
      },
    })
    .png()
    .toBuffer();
}

// Generate artwork without embedding customer names,
// identifiers, credentials or other personal information.
export async function buildAppleWalletStripArtwork(
  content: LoyaltyWalletContent,
  scale: ArtworkScale,
): Promise<Buffer> {
  if (content.provider !== "APPLE") {
    throw new Error("LOYALTY_APPLE_WALLET_PROVIDER_MISMATCH");
  }

  if (scale !== 1 && scale !== 2 && scale !== 3) {
    throw new Error("LOYALTY_APPLE_WALLET_INVALID_ARTWORK_SCALE");
  }

  const width = STRIP_WIDTH * scale;
  const height = STRIP_HEIGHT * scale;

  const canvas = sharp({
    create: {
      width,
      height,
      channels: 4,
      background: COLORS.background,
    },
  });

  // Unavailable passes must not display previous stamp balances.
  if (content.availability === "UNAVAILABLE") {
    return canvas.png().toBuffer();
  }

  const { availableStamps, requiredStamps } = content;

  if (
    !Number.isSafeInteger(availableStamps) ||
    availableStamps < 0 ||
    !Number.isSafeInteger(requiredStamps) ||
    requiredStamps < 1
  ) {
    throw new Error("LOYALTY_APPLE_WALLET_INVALID_STAMP_BALANCE");
  }

  // Preserve accurate native counts for nonstandard
  // program configurations without overcrowding the artwork.
  if (requiredStamps > MAX_VISUAL_STAMPS) {
    return canvas.png().toBuffer();
  }

  const diameter = 30 * scale;
  const gap = 10 * scale;

  const totalWidth = requiredStamps * diameter + (requiredStamps - 1) * gap;

  const startX = Math.round((width - totalWidth) / 2);
  const top = height - diameter - 12 * scale;

  const emblemSize = 19 * scale;

  const [earnedEmblem, pendingEmblem] = await Promise.all([
    createStampEmblem(true, emblemSize),
    createStampEmblem(false, emblemSize),
  ]);

  const overlays: OverlayOptions[] = [];

  for (let index = 0; index < requiredStamps; index++) {
    const filled = index < availableStamps;

    const left = startX + index * (diameter + gap);

    const circle = Buffer.from(`
      <svg xmlns="http://www.w3.org/2000/svg"
        width="${diameter}"
        height="${diameter}"
        viewBox="0 0 ${diameter} ${diameter}">
        <circle
          cx="${diameter / 2}"
          cy="${diameter / 2}"
          r="${diameter / 2 - scale}"
          fill="${filled ? COLORS.gold : COLORS.dark}"
          stroke="${filled ? COLORS.gold : COLORS.muted}"
          stroke-width="${scale}"
        />
      </svg>
    `);

    overlays.push({
      input: circle,
      left,
      top,
    });

    overlays.push({
      input: filled ? earnedEmblem : pendingEmblem,
      left: left + Math.floor((diameter - emblemSize) / 2),
      top: top + Math.floor((diameter - emblemSize) / 2),
    });
  }

  return canvas.composite(overlays).png().toBuffer();
}

// Prepare the standard and Retina pass image variants.
export async function buildAppleWalletStripAssets(
  content: LoyaltyWalletContent,
): Promise<Record<string, Buffer>> {
  const [standard, retina, highResolution] = await Promise.all([
    buildAppleWalletStripArtwork(content, 1),
    buildAppleWalletStripArtwork(content, 2),
    buildAppleWalletStripArtwork(content, 3),
  ]);

  return {
    "strip.png": standard,
    "strip@2x.png": retina,
    "strip@3x.png": highResolution,
  };
}
