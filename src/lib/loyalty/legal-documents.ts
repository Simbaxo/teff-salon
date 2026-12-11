export type LoyaltyLegalDocument = Readonly<{
  version: string;

  status: "DRAFT" | "PUBLISHED";

  effectiveAt: string | null;

  path: string;
}>;

export const REWARDS_LAUNCH_AT = "2027-01-02T00:00:00-05:00";

// Approved production versions become public on the launch date.

export const REWARDS_LEGAL_DOCUMENTS = Object.freeze({
  terms: Object.freeze({
    version: "rewards-v1.0",

    status: "PUBLISHED",

    effectiveAt: REWARDS_LAUNCH_AT,

    path: "/rewards/terminos",
  } satisfies LoyaltyLegalDocument),

  privacy: Object.freeze({
    version: "privacy-v1.1",

    status: "PUBLISHED",

    effectiveAt: REWARDS_LAUNCH_AT,

    path: "/privacidad",
  } satisfies LoyaltyLegalDocument),
});

export const LOCAL_REWARDS_LEGAL_VERSIONS = Object.freeze({
  termsVersion: "local-test-v1",

  privacyPolicyVersion: "local-test-v1",
});

export type LoyaltyLegalVersions = {
  termsVersion: string;

  privacyPolicyVersion: string;
};

export function isLoyaltyLegalDocumentEffective(
  document: LoyaltyLegalDocument,
  now = new Date(),
): boolean {
  if (document.status !== "PUBLISHED" || document.effectiveAt === null) {
    return false;
  }

  const effectiveAt = new Date(document.effectiveAt);

  return Number.isFinite(effectiveAt.getTime()) && effectiveAt <= now;
}

export function resolveApprovedLoyaltyLegalVersions(input: {
  termsVersion: string | undefined;

  privacyPolicyVersion: string | undefined;

  now?: Date;
}): LoyaltyLegalVersions | null {
  const { termsVersion, privacyPolicyVersion, now = new Date() } = input;

  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_INVALID_LEGAL_TIMESTAMP");
  }

  // Preserve the isolated local testing workflow.

  if (
    (process.env.NODE_ENV === "development" ||
      process.env.NODE_ENV === "test") &&
    termsVersion === LOCAL_REWARDS_LEGAL_VERSIONS.termsVersion &&
    privacyPolicyVersion === LOCAL_REWARDS_LEGAL_VERSIONS.privacyPolicyVersion
  ) {
    return {
      ...LOCAL_REWARDS_LEGAL_VERSIONS,
    };
  }

  const { terms, privacy } = REWARDS_LEGAL_DOCUMENTS;

  // Environment configuration cannot independently
  // authorize an unpublished legal document.

  if (
    termsVersion !== terms.version ||
    privacyPolicyVersion !== privacy.version ||
    !isLoyaltyLegalDocumentEffective(terms, now) ||
    !isLoyaltyLegalDocumentEffective(privacy, now)
  ) {
    return null;
  }

  return {
    termsVersion: terms.version,

    privacyPolicyVersion: privacy.version,
  };
}

export function getConfiguredLoyaltyLegalVersions(
  now: Date = new Date(),
): LoyaltyLegalVersions | null {
  return resolveApprovedLoyaltyLegalVersions({
    termsVersion: process.env.TEFF_LOYALTY_TERMS_VERSION,

    privacyPolicyVersion: process.env.TEFF_LOYALTY_PRIVACY_VERSION,

    now,
  });
}
