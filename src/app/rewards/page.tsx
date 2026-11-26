import type { Metadata } from "next";

import RewardsLayout from "./RewardsLayout";

import { isLoyaltyAuthEnabled } from "@/lib/loyalty/auth-enabled";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "TEFF Rewards",
  description:
    "Acumula sellos y disfruta beneficios exclusivos con TEFF Rewards.",
};

export default function RewardsPage() {
  const enabled = isLoyaltyAuthEnabled();

  const termsVersion = process.env.TEFF_LOYALTY_TERMS_VERSION ?? "";

  const privacyPolicyVersion = process.env.TEFF_LOYALTY_PRIVACY_VERSION ?? "";

  const enrollmentAvailable =
    enabled && Boolean(termsVersion) && Boolean(privacyPolicyVersion);

  return (
    <RewardsLayout
      enrollmentAvailable={enrollmentAvailable}
      termsVersion={termsVersion}
      privacyPolicyVersion={privacyPolicyVersion}
    />
  );
}
