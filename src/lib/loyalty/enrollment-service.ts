import type { Prisma } from "@/generated/prisma/client";
import {
  normalizeLoyaltyPhone,
  lockLoyaltyPhoneIdentity,
} from "./identity-lock";
import { lockLoyaltyMember } from "./locks";
import { loadLoyaltyProgram } from "./program-repository";
import { loadLoyaltyCustomerPurchaseHistory } from "./customer-purchase-history";
import { issueLoyaltyWelcomeReward } from "./welcome-issuance";
import { recordLoyaltyReferral } from "./referral-repository";
import { resolveRewardsEnrollmentAttribution } from "./enrollment-attribution";
import { appendLoyaltyAudit, type LoyaltyAuditInput } from "./audit-repository";
import { verifyLoyaltyVerification } from "./verification-service";
import { createLoyaltyNotifications } from "./notification-repository";
import { buildLoyaltyNotificationTemplate } from "./notification-templates";
import { runOptionalLoyaltyNotification } from "./notification-safety";
import { validateCompleteRewardsTermsConsistency } from "./published-terms";
import {
  generateLoyaltySessionToken,
  hashLoyaltySessionToken,
  getLoyaltySessionExpiration,
} from "./auth-security";
import { resolveApprovedLoyaltyLegalVersions } from "./legal-documents";
import { assertLocalLegalVersionDatabase } from "./legal-local-database";

export type LoyaltyEnrollmentInput = {
  challengeId: string;
  phone: string;
  code: string;
  name: string;

  acceptedTerms: boolean;
  acceptedPrivacyPolicy: boolean;
  whatsappConsent: boolean;
  referralCode?: string;
  enrollmentSource?: unknown;
  enrollmentSourceConsentVersion?: unknown;

  // These versions must originate from trusted
  // server-side policy configuration.
  termsVersion: string;
  privacyPolicyVersion: string;

  now: Date;
};

type EnrollmentFailure = {
  success: false;
  reason: string;
  message: string;
};

type EnrollmentSuccess = {
  success: true;
  data: {
    customerId: number;
    memberId: number;
    welcomeRewardId: number | null;
    welcomeRewardIssued: boolean;
    requiresOwnerReview: boolean;
    sessionToken: string;
    sessionExpiresAt: Date;
  };
};

function reject(reason: string, message: string): EnrollmentFailure {
  return {
    success: false,
    reason,
    message,
  };
}

// Verify phone ownership and enroll the customer
// within one protected transaction.
//
// Never accept a previously verified challenge ID
// as sufficient authorization by itself.

export async function enrollLoyaltyCustomer(
  tx: Prisma.TransactionClient,
  input: LoyaltyEnrollmentInput,
): Promise<EnrollmentSuccess | EnrollmentFailure> {
  const {
    challengeId,
    code,
    now,
    acceptedTerms,
    acceptedPrivacyPolicy,
    whatsappConsent,
    termsVersion,
    privacyPolicyVersion,
  } = input;

  const phone = normalizeLoyaltyPhone(input.phone);

  if (!phone) {
    return reject("INVALID_PHONE", "Ingresa un número de celular válido.");
  }

  const name = typeof input.name === "string" ? input.name.trim() : "";

  if (name.length < 2 || name.length > 100) {
    return reject("INVALID_NAME", "Ingresa tu nombre completo.");
  }

  if (acceptedTerms !== true || acceptedPrivacyPolicy !== true) {
    return reject(
      "CONSENT_REQUIRED",
      "Debes aceptar los términos y la política de privacidad.",
    );
  }

  if (typeof whatsappConsent !== "boolean") {
    return reject(
      "INVALID_CONSENT",
      "La información de consentimiento no es válida.",
    );
  }

  const approvedVersions = resolveApprovedLoyaltyLegalVersions({
    termsVersion,
    privacyPolicyVersion,
    now,
  });

  if (!approvedVersions) {
    return reject(
      "LEGAL_DOCUMENTS_NOT_APPROVED",
      "Los documentos legales del programa requieren aprobación.",
    );
  }

  await assertLocalLegalVersionDatabase(tx, approvedVersions.termsVersion);

  const configuration = await loadLoyaltyProgram(tx, "SHARED");

  if (!configuration.success || configuration.data.status !== "ACTIVE") {
    return reject(
      "PROGRAM_INACTIVE",
      "Las inscripciones no están disponibles actualmente.",
    );
  }

  const program = configuration.data;

  const termsValidation = validateCompleteRewardsTermsConsistency(
    program,
    termsVersion,
    privacyPolicyVersion,
    now,
  );

  if (!termsValidation.valid) {
    return reject(termsValidation.code, termsValidation.message);
  }

  // Maintain the established locking order:
  // program -> phone -> membership.

  await lockLoyaltyPhoneIdentity(tx, phone);

  const verification = await verifyLoyaltyVerification(tx, {
    challengeId,
    phone,
    code,
    now,
  });

  // Return normally so incorrect OTP attempts
  // are committed instead of rolled back.

  if (!verification.success) {
    return verification;
  }

  // Consume this challenge in the same transaction.
  // If enrollment fails unexpectedly, all changes
  // must roll back together.

  const consumed = await tx.loyaltyVerification.updateMany({
    where: {
      id: challengeId,
      phone,
      status: "VERIFIED",
      consumedAt: null,
      expiresAt: {
        gt: now,
      },
    },
    data: {
      consumedAt: now,
    },
  });

  if (consumed.count !== 1) {
    throw new Error("LOYALTY_VERIFICATION_CONSUMPTION_FAILED");
  }

  // Match the existing customer by their
  // normalized and verified phone number.

  let customer = await tx.customer.findUnique({
    where: { phone },
  });

  const phoneMembership = await tx.loyaltyMember.findUnique({
    where: {
      verifiedPhone: phone,
    },
  });

  // Do not create duplicate identities when
  // an existing membership has conflicting data.

  if (
    phoneMembership &&
    (!customer || phoneMembership.customerId !== customer.id)
  ) {
    return reject(
      "REQUIRES_OWNER_REVIEW",
      "Tu membresía requiere revisión. Comunícate con TEFF.",
    );
  }

  if (!customer) {
    customer = await tx.customer.create({
      data: {
        name,
        phone,
      },
    });
  }

  // Existing customer names and contact
  // information must not be overwritten.

  const existingMembership = await tx.loyaltyMember.findUnique({
    where: {
      customerId: customer.id,
    },
  });

  if (existingMembership) {
    await lockLoyaltyMember(tx, existingMembership.id);

    // Existing members must use the dedicated
    // verified login workflow.

    return reject(
      "MEMBER_ALREADY_ENROLLED",
      "Ya tienes una membresía TEFF Rewards. Ingresa a tu tarjeta digital.",
    );
  }

  // Create the verified membership.

  const member = await tx.loyaltyMember.create({
    data: {
      customerId: customer.id,

      status: "ACTIVE",

      verifiedPhone: phone,
      phoneVerifiedAt: now,

      enrolledAt: now,
      ...resolveRewardsEnrollmentAttribution(
        input.enrollmentSource,
        input.enrollmentSourceConsentVersion,
        now,
      ),

      termsAcceptedAt: now,
      termsVersion,

      privacyPolicyAcceptedAt: now,
      privacyPolicyVersion,

      whatsappConsent,
      whatsappConsentUpdatedAt: now,
    },
  });

  await lockLoyaltyMember(tx, member.id);

  // Associate the consumed challenge with
  // the newly created membership.

  await tx.loyaltyVerification.update({
    where: {
      id: challengeId,
    },
    data: {
      memberId: member.id,
    },
  });

  // Record immutable enrollment and consent evidence.
  // Never include phone numbers, verification codes or tokens.

  const auditEvents: Pick<
    LoyaltyAuditInput,
    "action" | "description" | "newState" | "idempotencyKey"
  >[] = [
    {
      action: "MEMBER_ENROLLED" as const,
      description: "Cliente inscrito en TEFF Rewards.",
      newState: {
        status: member.status,
        customerId: customer.id,
        enrolledAt: now.toISOString(),
      },
      idempotencyKey: `loyalty-audit:member-enrolled:${member.id}`,
    },
    {
      action: "PHONE_VERIFIED" as const,
      description: "Identidad del cliente verificada.",
      newState: {
        identityVerified: true,
        verifiedAt: now.toISOString(),
      },
      idempotencyKey: `loyalty-audit:identity-verified:${member.id}:${challengeId}`,
    },
    {
      action: "CONSENT_UPDATED" as const,
      description: "Consentimientos de inscripción registrados.",
      newState: {
        termsAccepted: true,
        termsVersion,
        privacyPolicyAccepted: true,
        privacyPolicyVersion,
        whatsappConsent,
        acceptedAt: now.toISOString(),
      },
      idempotencyKey: `loyalty-audit:enrollment-consent:${member.id}`,
    },
  ];

  for (const event of auditEvents) {
    const audit = await appendLoyaltyAudit(tx, {
      memberId: member.id,
      actorUserId: null,
      entityType: "LoyaltyMember",
      entityId: member.id,
      programVersion: program.version,
      action: event.action,
      description: event.description,
      newState: event.newState,
      idempotencyKey: event.idempotencyKey,
    });

    if (audit.duplicate) {
      throw new Error("LOYALTY_ENROLLMENT_AUDIT_CONFLICT");
    }
  }

  // Determine welcome eligibility from actual
  // completed sales, not customer declarations.

  const purchaseHistory = await loadLoyaltyCustomerPurchaseHistory(tx, {
    customerId: customer.id,
  });

  const requiresOwnerReview = purchaseHistory.status === "REQUIRES_REVIEW";

  let welcomeRewardId: number | null = null;
  let welcomeRewardIssued = false;

  if (
    purchaseHistory.status === "NEW_CUSTOMER" &&
    purchaseHistory.eligibleForWelcomeReward
  ) {
    const welcome = await issueLoyaltyWelcomeReward(tx, {
      program,
      member,
      isNewCustomer: true,
      now,
      actorUserId: null,
    });

    if (welcome.status === "ISSUED" && welcome.reward) {
      welcomeRewardId = welcome.reward.id;
      welcomeRewardIssued = true;
    }

    // Allow normal enrollment while new referral credits are paused.
    if (input.referralCode && !program.referralCampaignPaused) {
      await recordLoyaltyReferral(tx, {
        code: input.referralCode,
        referredMember: member,
      });
    }
  }

  // Register the welcome notification without
  // making enrollment dependent on notification
  // persistence.

  await runOptionalLoyaltyNotification(tx, () =>
    createLoyaltyNotifications(tx, {
      program,
      member,

      template: buildLoyaltyNotificationTemplate({
        type: "WELCOME",
      }),

      eventKey: `enrollment:${member.id}`,

      now,
    }),
  );

  // Establish a separate authenticated customer
  // session. Only the token hash is persisted.

  const sessionToken = generateLoyaltySessionToken();

  const sessionExpiresAt = getLoyaltySessionExpiration(now);

  await tx.loyaltySession.create({
    data: {
      memberId: member.id,
      tokenHash: hashLoyaltySessionToken(sessionToken),
      verifiedPhone: phone,
      expiresAt: sessionExpiresAt,
      lastSeenAt: now,
    },
  });

  return {
    success: true,
    data: {
      customerId: customer.id,
      memberId: member.id,
      welcomeRewardId,
      welcomeRewardIssued,
      requiresOwnerReview,
      sessionToken,
      sessionExpiresAt,
    },
  };
}
