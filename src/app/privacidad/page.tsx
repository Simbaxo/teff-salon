import type { Metadata } from "next";
import OriginalPrivacyPolicyDocument from "@/lib/loyalty/legal-archive/privacy-original/Document";
import PublishedPrivacyPolicyDocument from "@/lib/loyalty/legal-archive/privacy-v1.1-published/Document";
import BookingAttributionNotice from "./BookingAttributionNotice";
import CampaignPrivacyPolicyDocument from "@/lib/loyalty/legal-archive/privacy-v1.2-published/Document";
import {
  isLoyaltyLegalDocumentEffective,
  isRewardsCampaignLegalCopyEffective,
  REWARDS_LEGAL_DOCUMENTS,
} from "@/lib/loyalty/legal-documents";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Política de tratamiento de datos personales",
};

export default function PrivacyPolicyPage() {
  const Document = isRewardsCampaignLegalCopyEffective()
    ? CampaignPrivacyPolicyDocument
    : isLoyaltyLegalDocumentEffective(REWARDS_LEGAL_DOCUMENTS.privacy)
      ? PublishedPrivacyPolicyDocument
      : OriginalPrivacyPolicyDocument;

  return (
    <>
      <Document />
      <BookingAttributionNotice />
    </>
  );
}
