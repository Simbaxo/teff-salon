import HomeClient from "./HomeClient";

import { isLoyaltyAuthEnabled } from "@/lib/loyalty/auth-enabled";

import { getConfiguredLoyaltyLegalVersions } from "@/lib/loyalty/legal-documents";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const rewardsEnabled =
    isLoyaltyAuthEnabled() && getConfiguredLoyaltyLegalVersions() !== null;

  return <HomeClient rewardsEnabled={rewardsEnabled} />;
}
