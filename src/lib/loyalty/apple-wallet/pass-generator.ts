import { readFile } from "node:fs/promises";
import path from "node:path";

import { PKPass } from "passkit-generator";

import type { LoyaltyWalletSyncData } from "../wallet-sync-data";

import { buildLoyaltyWalletContent } from "../wallet-content";

import { getLoyaltyAppleWalletConfig } from "./config";

import { loadLoyaltyAppleWalletCertificates } from "./certificates";

import { buildAppleWalletPassMetadata } from "./pass-metadata";

import { buildAppleWalletStripAssets } from "./artwork";

const ASSET_DIRECTORY = path.join(
  process.cwd(),
  "src",
  "lib",
  "loyalty",
  "apple-wallet",
  "assets",
);

const STATIC_ASSET_NAMES = [
  "icon.png",
  "icon@2x.png",
  "icon@3x.png",

  "logo.png",
  "logo@2x.png",
  "logo@3x.png",
] as const;

const MAX_PASS_BYTES = 5 * 1024 * 1024;

type GenerateAppleWalletPassInput = {
  data: LoyaltyWalletSyncData;
  authenticationTokenHash: string | null;
  now?: Date;
};

// Load only explicitly approved branding files.
async function loadAppleWalletStaticAssets(): Promise<Record<string, Buffer>> {
  const entries = await Promise.all(
    STATIC_ASSET_NAMES.map(async (name) => {
      const buffer = await readFile(path.join(ASSET_DIRECTORY, name));

      if (buffer.length === 0) {
        throw new Error("LOYALTY_APPLE_WALLET_EMPTY_BRANDING_ASSET");
      }

      return [name, buffer] as const;
    }),
  );

  return Object.fromEntries(entries);
}

// Generate a signed Apple Wallet pass entirely in memory.
// The caller must independently authorize access to the pass.
export async function generateLoyaltyAppleWalletPass(
  input: GenerateAppleWalletPassInput,
) {
  const { data, authenticationTokenHash, now = new Date() } = input;

  const config = getLoyaltyAppleWalletConfig();

  if (!config) {
    throw new Error("LOYALTY_APPLE_WALLET_DISABLED");
  }

  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_APPLE_WALLET_INVALID_TIMESTAMP");
  }

  if (data.pass.provider !== "APPLE") {
    throw new Error("LOYALTY_APPLE_WALLET_PROVIDER_MISMATCH");
  }

  const credentials = loadLoyaltyAppleWalletCertificates(now);

  if (!credentials) {
    throw new Error("LOYALTY_APPLE_WALLET_CERTIFICATES_UNAVAILABLE");
  }

  // Validate metadata and authentication before
  // performing image generation or pass signing.
  const metadata = buildAppleWalletPassMetadata({
    data,
    authenticationTokenHash,
  });

  const content = buildLoyaltyWalletContent(data);

  const [staticAssets, stripAssets] = await Promise.all([
    loadAppleWalletStaticAssets(),
    buildAppleWalletStripAssets(content),
  ]);

  const files: Record<string, Buffer> = {
    ...staticAssets,
    ...stripAssets,

    "pass.json": Buffer.from(JSON.stringify(metadata), "utf8"),
  };

  let buffer: Buffer;

  try {
    // PassKit generates the manifest, signature
    // and final ZIP-compatible .pkpass bundle.
    const pass = new PKPass(files, credentials.certificates);

    buffer = pass.getAsBuffer();
  } catch {
    // Do not expose certificate contents, authentication
    // tokens or library errors through public endpoints.
    throw new Error("LOYALTY_APPLE_WALLET_PASS_SIGNING_FAILED");
  }

  if (buffer.length === 0 || buffer.length > MAX_PASS_BYTES) {
    throw new Error("LOYALTY_APPLE_WALLET_INVALID_PASS_SIZE");
  }

  // Return only the signed bundle and safe response metadata.
  return {
    buffer,

    mimeType: config.mimeType,

    filename: "teff-rewards.pkpass",

    passId: data.pass.id,
    revision: data.pass.revision,
  };
}

export type GeneratedLoyaltyAppleWalletPass = Awaited<
  ReturnType<typeof generateLoyaltyAppleWalletPass>
>;
