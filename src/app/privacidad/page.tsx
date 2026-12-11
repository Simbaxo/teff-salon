import type { Metadata } from "next";

import OriginalPrivacyPolicyDocument from "@/lib/loyalty/legal-archive/privacy-original/Document";
import PublishedPrivacyPolicyDocument from "@/lib/loyalty/legal-archive/privacy-v1.1-published/Document";
import CampaignPrivacyPolicyDocument from "@/lib/loyalty/legal-archive/privacy-v1.2-published/Document";
import {
  isLoyaltyLegalDocumentEffective,
  isRewardsCampaignLegalCopyEffective,
  REWARDS_LEGAL_DOCUMENTS,
} from "@/lib/loyalty/legal-documents";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Política de tratamiento de datos personales | TEFF Beauty Salon",
};

export default function PrivacyPolicyPage() {
  if (isRewardsCampaignLegalCopyEffective()) {
    return <CampaignPrivacyPolicyDocument />;
  }

  if (isLoyaltyLegalDocumentEffective(REWARDS_LEGAL_DOCUMENTS.privacy)) {
    return <PublishedPrivacyPolicyDocument />;
  }

  return <OriginalPrivacyPolicyDocument />;
}
