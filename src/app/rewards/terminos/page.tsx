import type { Metadata } from "next";

import RewardsTermsDocument from "@/lib/loyalty/legal-archive/rewards-v1.0/Document";

export const metadata: Metadata = {
  title: "Términos y condiciones de TEFF Rewards",
};

export default function RewardsTermsPage() {
  return <RewardsTermsDocument />;
}
