import type { Metadata } from "next";

import RewardsLayout from "./RewardsLayout";

import { prisma } from "@/lib/prisma";

import { isLoyaltyAuthEnabled } from "@/lib/loyalty/auth-enabled";

import { loadLoyaltyProgram } from "@/lib/loyalty/program-repository";

import { getConfiguredLoyaltyLegalVersions } from "@/lib/loyalty/legal-documents";

import {
  getPublicRewardsProgram,
  type PublicRewardsProgram,
} from "@/lib/loyalty/public-program-config";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "TEFF Rewards",
  description:
    "Acumula sellos y disfruta beneficios exclusivos con TEFF Rewards.",
};

export default async function RewardsPage() {
  const enabled = isLoyaltyAuthEnabled();

  const legalVersions = getConfiguredLoyaltyLegalVersions();

  const termsVersion = legalVersions?.termsVersion ?? "";

  const privacyPolicyVersion = legalVersions?.privacyPolicyVersion ?? "";

  let program: PublicRewardsProgram | null = null;

  // Never query loyalty records when the public
  // Rewards feature is disabled.

  if (enabled) {
    const configuration = await prisma.$transaction((tx) =>
      loadLoyaltyProgram(tx, "SHARED"),
    );

    if (configuration.success) {
      program = getPublicRewardsProgram(configuration.data);
    }
  }

  const memberAccessAvailable =
    enabled &&
    program !== null &&
    (program.status === "ACTIVE" || program.status === "PAUSED");

  const enrollmentAvailable =
    memberAccessAvailable &&
    program?.status === "ACTIVE" &&
    legalVersions !== null;

  return (
    <RewardsLayout
      program={program}
      memberAccessAvailable={memberAccessAvailable}
      enrollmentAvailable={enrollmentAvailable}
      termsVersion={termsVersion}
      privacyPolicyVersion={privacyPolicyVersion}
    />
  );
}
