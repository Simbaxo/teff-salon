import type { Metadata } from "next";
import { notFound } from "next/navigation";

import DraftRewardsTermsDocument from "@/lib/loyalty/legal-archive/rewards-v1.0/Document";
import PublishedRewardsTermsDocument from "@/lib/loyalty/legal-archive/rewards-v1.0-published/Document";
import CampaignRewardsTermsDocument from "@/lib/loyalty/legal-archive/rewards-v1.1-published/Document";
import {
  isLoyaltyLegalDocumentEffective,
  isRewardsCampaignLegalCopyEffective,
  REWARDS_LEGAL_DOCUMENTS,
} from "@/lib/loyalty/legal-documents";
import { isLoyaltyAuthEnabled } from "@/lib/loyalty/auth-enabled";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Términos y condiciones de TEFF Rewards",
};

export default function RewardsTermsPage() {
  if (isRewardsCampaignLegalCopyEffective()) {
    return <CampaignRewardsTermsDocument />;
  }

  if (isLoyaltyLegalDocumentEffective(REWARDS_LEGAL_DOCUMENTS.terms)) {
    return <PublishedRewardsTermsDocument />;
  }

  const isLocalPreview =
    (process.env.NODE_ENV === "development" ||
      process.env.NODE_ENV === "test") &&
    isLoyaltyAuthEnabled();

  if (isLocalPreview) {
    return <DraftRewardsTermsDocument />;
  }

  notFound();
}
