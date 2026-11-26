import HomeClient from "./HomeClient";

import { isLoyaltyAuthEnabled } from "@/lib/loyalty/auth-enabled";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const rewardsEnabled =
    isLoyaltyAuthEnabled() &&
    Boolean(process.env.TEFF_LOYALTY_TERMS_VERSION) &&
    Boolean(process.env.TEFF_LOYALTY_PRIVACY_VERSION);

  return <HomeClient rewardsEnabled={rewardsEnabled} />;
}
