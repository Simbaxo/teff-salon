import { evaluateLoyaltyOperation } from "./program-permissions";

import { calculateRewardExpiration, areLoyaltyStampsExpired } from "./dates";

import { validateLoyaltyConfig } from "./validate-config";

import { validateLoyaltyDiscountTerms } from "./discounts";
import { BIRTHDAY_REWARD_TERMS, getBirthdayRewardWindow } from "./birthday-reward-dates";
import { REFERRAL_REWARD_TERMS } from "./referral-code";

import type {
  LoyaltyProgramConfig,
  LoyaltyMemberRecord,
  LoyaltyStampRecord,
  LoyaltyDiscountTerms,
  LoyaltyFailureReason,
  LoyaltyResult,
} from "./types";

export type LoyaltyRewardIssue = LoyaltyDiscountTerms & {
  memberId: number;
  status: "AVAILABLE";
  programVersion: number;
  requiredStamps: number;
  earnedAt: Date;
  issuedAt: Date;
  expiresAt: Date;
  validityDays: number;
  stampIds: number[];
  idempotencyKey: string;
} & (
  | { type: "WELCOME" | "VISIT_MILESTONE" | "BIRTHDAY" }
  | { type: "REFERRAL"; referredMemberId: number }
);

export type LoyaltyMilestoneInput = {
  program: LoyaltyProgramConfig;
  member: LoyaltyMemberRecord;
  stamps: readonly LoyaltyStampRecord[];
  now: Date;
};

export type LoyaltyWelcomeInput = {
  program: LoyaltyProgramConfig;
  member: LoyaltyMemberRecord;

  // Must be determined from trusted customer history.
  isNewCustomer: boolean;
  alreadyIssuedWelcomeReward: boolean;

  now: Date;
};

function reject(
  reason: LoyaltyFailureReason,
  message: string,
): LoyaltyResult<LoyaltyRewardIssue> {
  return {
    success: false,
    reason,
    message,
  };
}

function isValidDate(value: Date | null): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}

function validateMember(
  member: LoyaltyMemberRecord,
  now: Date,
): LoyaltyResult<null> {
  if (
    !Number.isSafeInteger(member.id) ||
    member.id <= 0 ||
    !Number.isSafeInteger(member.customerId) ||
    member.customerId <= 0
  ) {
    return {
      success: false,
      reason: "CUSTOMER_NOT_ELIGIBLE",
      message: "La membresía no es válida.",
    };
  }

  if (member.status !== "ACTIVE") {
    return {
      success: false,
      reason: "MEMBER_SUSPENDED",
      message: "La membresía no está activa.",
    };
  }

  if (
    typeof member.verifiedPhone !== "string" ||
    !/^\+[1-9]\d{7,14}$/.test(member.verifiedPhone) ||
    !isValidDate(member.phoneVerifiedAt) ||
    member.phoneVerifiedAt > now
  ) {
    return {
      success: false,
      reason: "PHONE_NOT_VERIFIED",
      message: "El celular debe estar verificado.",
    };
  }

  if (!isValidDate(member.enrolledAt) || member.enrolledAt > now) {
    return {
      success: false,
      reason: "CUSTOMER_NOT_ELIGIBLE",
      message: "La fecha de inscripción no es válida.",
    };
  }

  if (
    !isValidDate(member.termsAcceptedAt) ||
    member.termsAcceptedAt > now ||
    !member.termsVersion?.trim() ||
    !isValidDate(member.privacyPolicyAcceptedAt) ||
    member.privacyPolicyAcceptedAt > now ||
    !member.privacyPolicyVersion?.trim()
  ) {
    return {
      success: false,
      reason: "CONSENT_REQUIRED",
      message:
        "El cliente debe aceptar los términos y la política de privacidad.",
    };
  }

  return {
    success: true,
    data: null,
  };
}

// Prepare one milestone reward using the oldest
// available qualifying stamps.
//
// The caller must lock the membership and persist
// the reward and stamp consumption atomically.
export function prepareLoyaltyMilestoneReward(
  input: LoyaltyMilestoneInput,
): LoyaltyResult<LoyaltyRewardIssue> {
  const { program, member, stamps, now } = input;

  const permission = evaluateLoyaltyOperation(program.status, "ISSUE_REWARD");

  if (!permission.success) {
    return permission;
  }

  if (!validateLoyaltyConfig(program).valid) {
    return reject(
      "PROGRAM_NOT_CONFIGURED",
      "La configuración del programa no es válida.",
    );
  }

  if (!isValidDate(now)) {
    return reject("INVALID_REWARD_TERMS", "La fecha de emisión no es válida.");
  }

  const memberValidation = validateMember(member, now);

  if (!memberValidation.success) {
    return memberValidation;
  }

  if (
    member.lastQualifyingVisitAt !== null &&
    (!isValidDate(member.lastQualifyingVisitAt) ||
      member.lastQualifyingVisitAt > now)
  ) {
    return reject(
      "CUSTOMER_NOT_ELIGIBLE",
      "La última visita del cliente no es válida.",
    );
  }

  const seenStampIds = new Set<number>();
  const availableDates = new Set<string>();
  const availableStamps: LoyaltyStampRecord[] = [];

  for (const stamp of stamps) {
    if (stamp.memberId !== member.id) {
      return reject(
        "CUSTOMER_NOT_ELIGIBLE",
        "Los sellos no corresponden a la membresía.",
      );
    }

    if (
      !Number.isSafeInteger(stamp.id) ||
      stamp.id <= 0 ||
      seenStampIds.has(stamp.id)
    ) {
      return reject(
        "REQUIRES_OWNER_REVIEW",
        "Se encontraron sellos duplicados o inválidos.",
      );
    }

    seenStampIds.add(stamp.id);

    if (stamp.status !== "AVAILABLE") {
      continue;
    }

    if (
      stamp.rewardId !== null ||
      stamp.consumedAt !== null ||
      stamp.expiredAt !== null ||
      stamp.reversedAt !== null ||
      !isValidDate(stamp.earnedAt) ||
      stamp.earnedAt > now ||
      availableDates.has(stamp.visitDate)
    ) {
      return reject(
        "REQUIRES_OWNER_REVIEW",
        "Se encontraron sellos con información inconsistente.",
      );
    }

    availableDates.add(stamp.visitDate);
    availableStamps.push(stamp);
  }

  if (availableStamps.length > 0 && member.lastQualifyingVisitAt === null) {
    return reject(
      "REQUIRES_OWNER_REVIEW",
      "No se encontró la última visita elegible.",
    );
  }

  if (
    areLoyaltyStampsExpired(
      member.lastQualifyingVisitAt,
      program.stampInactivityDays,
      now,
    )
  ) {
    return reject(
      "INSUFFICIENT_STAMPS",
      "Los sellos acumulados han vencido por inactividad.",
    );
  }

  if (availableStamps.length < program.stampsRequired) {
    return reject(
      "INSUFFICIENT_STAMPS",
      "El cliente todavía no tiene suficientes sellos.",
    );
  }

  // Deterministic selection of the oldest stamps.
  availableStamps.sort(
    (first, second) =>
      first.earnedAt.getTime() - second.earnedAt.getTime() ||
      first.id - second.id,
  );

  const selectedStamps = availableStamps.slice(0, program.stampsRequired);

  const stampIds = selectedStamps.map((stamp) => stamp.id);

  const terms: LoyaltyDiscountTerms = {
    discountPercent: program.rewardDiscountPercent,
    maximumDiscount: program.rewardMaximumDiscount,
    minimumPurchase: program.rewardMinimumPurchase,
    protectTechnicianCommissions: program.protectTechnicianCommissions,
  };

  if (!validateLoyaltyDiscountTerms(terms)) {
    return reject(
      "INVALID_REWARD_TERMS",
      "Las condiciones de la recompensa no son válidas.",
    );
  }

  let expiresAt: Date;

  try {
    expiresAt = calculateRewardExpiration(now, program.rewardValidityDays);
  } catch {
    return reject(
      "INVALID_REWARD_TERMS",
      "La vigencia de la recompensa no es válida.",
    );
  }

  return {
    success: true,
    data: {
      ...terms,
      memberId: member.id,
      type: "VISIT_MILESTONE",
      status: "AVAILABLE",
      programVersion: program.version,
      requiredStamps: program.stampsRequired,
      earnedAt: new Date(now),
      issuedAt: new Date(now),
      expiresAt,
      validityDays: program.rewardValidityDays,
      stampIds,

      // Stable key for the exact set of consumed stamps.
      idempotencyKey: `loyalty-milestone:${member.id}:${[...stampIds]
        .sort((a, b) => a - b)
        .join("-")}`,
    },
  };
}

// Prepare the one-time welcome reward.
// Customer history and lifetime welcome eligibility
// must be verified by the server.
export function prepareLoyaltyWelcomeReward(
  input: LoyaltyWelcomeInput,
): LoyaltyResult<LoyaltyRewardIssue> {
  const { program, member, isNewCustomer, alreadyIssuedWelcomeReward, now } =
    input;

  const permission = evaluateLoyaltyOperation(
    program.status,
    "ISSUE_WELCOME_REWARD",
  );

  if (!permission.success) {
    return permission;
  }

  if (!validateLoyaltyConfig(program).valid) {
    return reject(
      "PROGRAM_NOT_CONFIGURED",
      "La configuración del programa no es válida.",
    );
  }

  if (!isValidDate(now)) {
    return reject("INVALID_REWARD_TERMS", "La fecha de emisión no es válida.");
  }

  const memberValidation = validateMember(member, now);

  if (!memberValidation.success) {
    return memberValidation;
  }

  if (!program.welcomeDiscountEnabled) {
    return reject(
      "WELCOME_REWARD_NOT_ELIGIBLE",
      "La promoción de bienvenida no está disponible.",
    );
  }

  if (alreadyIssuedWelcomeReward) {
    return reject(
      "WELCOME_REWARD_ALREADY_ISSUED",
      "El cliente ya recibió su recompensa de bienvenida.",
    );
  }

  if (isNewCustomer !== true) {
    return reject(
      "WELCOME_REWARD_NOT_ELIGIBLE",
      "Esta promoción es exclusiva para clientes nuevos.",
    );
  }

  const terms: LoyaltyDiscountTerms = {
    discountPercent: program.welcomeDiscountPercent,
    maximumDiscount: program.welcomeMaximumDiscount,
    minimumPurchase: program.welcomeMinimumPurchase,

    // Welcome discounts are shared between TEFF
    // and the technician through the normal commission split.
    protectTechnicianCommissions: false,
  };
  if (!validateLoyaltyDiscountTerms(terms)) {
    return reject(
      "INVALID_REWARD_TERMS",
      "Las condiciones de bienvenida no son válidas.",
    );
  }

  let expiresAt: Date;

  try {
    expiresAt = calculateRewardExpiration(
      member.enrolledAt,
      program.welcomeValidityDays,
    );
  } catch {
    return reject(
      "INVALID_REWARD_TERMS",
      "La vigencia de bienvenida no es válida.",
    );
  }

  if (now >= expiresAt) {
    return reject("REWARD_EXPIRED", "El período de bienvenida ha vencido.");
  }

  return {
    success: true,
    data: {
      ...terms,
      memberId: member.id,
      type: "WELCOME",
      status: "AVAILABLE",
      programVersion: program.version,
      requiredStamps: 0,
      earnedAt: new Date(member.enrolledAt),
      issuedAt: new Date(now),
      expiresAt,
      validityDays: program.welcomeValidityDays,
      stampIds: [],
      idempotencyKey: `loyalty-welcome:${member.id}`,
    },
  };
}

export function prepareLoyaltyBirthdayReward(input: {
  program: LoyaltyProgramConfig;
  member: LoyaltyMemberRecord;
  birthday: { monthDay: string; updatedAt: Date };
  now: Date;
}): LoyaltyResult<LoyaltyRewardIssue> {
  const { program, member, birthday, now } = input;
  const permission = evaluateLoyaltyOperation(program.status, "ISSUE_REWARD");
  if (!permission.success) return permission;

  if (!validateLoyaltyConfig(program).valid) {
    return reject("PROGRAM_NOT_CONFIGURED", "La configuración del programa no es válida.");
  }
  if (!isValidDate(now)) {
    return reject("INVALID_REWARD_TERMS", "La fecha de emisión no es válida.");
  }

  const memberValidation = validateMember(member, now);
  if (!memberValidation.success) return memberValidation;

  const window = getBirthdayRewardWindow(birthday.monthDay, now);
  if (
    !window ||
    !isValidDate(program.launchedAt) ||
    program.launchedAt > now ||
    program.launchedAt >= window.nextDay ||
    member.enrolledAt >= window.nextDay ||
    !isValidDate(birthday.updatedAt) ||
    birthday.updatedAt > now ||
    birthday.updatedAt >= window.nextDay
  ) {
    return reject("CUSTOMER_NOT_ELIGIBLE", "La recompensa de cumpleaños no está disponible.");
  }

  return {
    success: true,
    data: {
      ...BIRTHDAY_REWARD_TERMS,
      memberId: member.id,
      type: "BIRTHDAY",
      status: "AVAILABLE",
      programVersion: program.version,
      requiredStamps: 0,
      earnedAt: window.startsAt,
      issuedAt: now,
      expiresAt: window.expiresAt,
      stampIds: [],
      idempotencyKey: `loyalty-birthday:${member.id}:${window.year}`,
    },
  };
}

export function prepareLoyaltyReferralReward(input: {
  program: LoyaltyProgramConfig;
  member: LoyaltyMemberRecord;
  referredMemberId: number;
  now: Date;
}): LoyaltyResult<LoyaltyRewardIssue> {
  const { program, member, referredMemberId, now } = input;
  const permission = evaluateLoyaltyOperation(program.status, "ISSUE_REWARD");
  if (!permission.success) return permission;

  if (!validateLoyaltyConfig(program).valid) {
    return reject("PROGRAM_NOT_CONFIGURED", "La configuración del programa no es válida.");
  }
  if (!isValidDate(now) || !isValidDate(program.launchedAt) || program.launchedAt > now) {
    return reject("PROGRAM_INACTIVE", "El programa de recompensas no está activo.");
  }

  const memberValidation = validateMember(member, now);
  if (!memberValidation.success) return memberValidation;

  if (!Number.isSafeInteger(referredMemberId) || referredMemberId <= 0 || referredMemberId === member.id) {
    return reject("CUSTOMER_NOT_ELIGIBLE", "La invitación no cumple las condiciones.");
  }

  return {
    success: true,
    data: {
      ...REFERRAL_REWARD_TERMS,
      memberId: member.id,
      referredMemberId,
      type: "REFERRAL",
      status: "AVAILABLE",
      programVersion: program.version,
      requiredStamps: 0,
      earnedAt: now,
      issuedAt: now,
      expiresAt: calculateRewardExpiration(now, REFERRAL_REWARD_TERMS.validityDays),
      stampIds: [],
      idempotencyKey: `loyalty-referral:${member.id}:${referredMemberId}`,
    },
  };
}
