import type { Metadata } from "next";
import { notFound } from "next/navigation";

import RewardsTermsDocument from "@/lib/loyalty/legal-archive/rewards-v1.0/Document";
import {
  REWARDS_LEGAL_DOCUMENTS,
  type LoyaltyLegalDocument,
} from "@/lib/loyalty/legal-documents";
import { isLoyaltyAuthEnabled } from "@/lib/loyalty/auth-enabled";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Términos y condiciones de TEFF Rewards",
};

export default function RewardsTermsPage() {
  const document: LoyaltyLegalDocument = REWARDS_LEGAL_DOCUMENTS.terms;

  const isPublished =
    document.status === "PUBLISHED" &&
    document.effectiveAt !== null &&
    new Date(document.effectiveAt).getTime() <= Date.now();

  // Unpublished terms are accessible only during
  // explicitly enabled, isolated local development.
  const isLocalPreview =
    (process.env.NODE_ENV === "development" ||
      process.env.NODE_ENV === "test") &&
    isLoyaltyAuthEnabled();

  if (!isPublished && !isLocalPreview) {
    notFound();
  }

  return <RewardsTermsDocument />;
}
