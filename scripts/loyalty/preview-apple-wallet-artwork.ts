import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { buildAppleWalletStripAssets } from "../../src/lib/loyalty/apple-wallet/artwork";

import type { LoyaltyWalletContent } from "../../src/lib/loyalty/wallet-content";

async function main() {
  // Keep generated previews outside the repository.
  const outputDirectory = path.join("/tmp", "teff-wallet-preview");

  await mkdir(outputDirectory, {
    recursive: true,
  });

  const common = {
    contentVersion: 1,
    provider: "APPLE" as const,
    passId: "00000000-0000-4000-8000-000000000001",
  };

  // Generate every standard TEFF stamp balance.
  for (let stamps = 0; stamps <= 5; stamps++) {
    const content: LoyaltyWalletContent = {
      ...common,

      passStatus: "ACTIVE",
      availability: "AVAILABLE",

      firstName: "María",

      availableStamps: stamps,
      requiredStamps: 5,
      availableRewards: 1,

      programStatus: "ACTIVE",

      canEarnStamps: true,
      canRedeemRewards: true,
    };

    const assets = await buildAppleWalletStripAssets(content);

    await writeFile(
      path.join(outputDirectory, `stamps-${stamps}-of-5.png`),
      assets["strip@3x.png"],
    );

    console.log(`Generated: ${stamps}/5 stamps`);
  }

  // Confirm unavailable passes contain no stamp artwork.
  const revoked: LoyaltyWalletContent = {
    ...common,

    passStatus: "REVOKED",
    availability: "UNAVAILABLE",
    permanentlyRevoked: true,
  };

  const redacted = await buildAppleWalletStripAssets(revoked);

  await writeFile(
    path.join(outputDirectory, "revoked.png"),
    redacted["strip@3x.png"],
  );

  console.log("Generated: revoked pass");
  console.log(`\nPreview directory: ${outputDirectory}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
