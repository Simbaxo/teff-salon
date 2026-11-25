import type {
  LoyaltyProgram,
  LoyaltyMember,
  LoyaltyStamp,
  LoyaltyReward,
  LoyaltyRedemption,
} from "@/generated/prisma/client";

// Database-backed loyalty configuration.
export type LoyaltyProgramConfig = LoyaltyProgram;

// Existing loyalty database records.
export type LoyaltyMemberRecord = LoyaltyMember;
export type LoyaltyStampRecord = LoyaltyStamp;
export type LoyaltyRewardRecord = LoyaltyReward;
export type LoyaltyRedemptionRecord = LoyaltyRedemption;

// Supported program operations.
export type LoyaltyOperation =
  | "ENROLL"
  | "EARN_STAMP"
  | "ISSUE_REWARD"
  | "REDEEM_REWARD"
  | "ISSUE_WELCOME_REWARD"
  | "VIEW_CARD"
  | "SEND_NOTIFICATION"
  | "MANUAL_ADJUSTMENT"
  | "REVERSE_TRANSACTION";

// Reasons why a loyalty operation may be rejected.
export type LoyaltyFailureReason =
  | "PROGRAM_NOT_CONFIGURED"
  | "PROGRAM_INACTIVE"
  | "PROGRAM_PAUSED"
  | "MEMBER_NOT_FOUND"
  | "MEMBER_SUSPENDED"
  | "PHONE_NOT_VERIFIED"
  | "CONSENT_REQUIRED"
  | "CUSTOMER_NOT_ELIGIBLE"
  | "CUSTOMER_ATTRIBUTION_AMBIGUOUS"
  | "SALE_NOT_COMPLETED"
  | "SALE_ALREADY_PROCESSED"
  | "NO_ELIGIBLE_ITEMS"
  | "MINIMUM_PURCHASE_NOT_MET"
  | "DAILY_STAMP_LIMIT_REACHED"
  | "DAILY_REDEMPTION_LIMIT_REACHED"
  | "REWARD_NOT_FOUND"
  | "REWARD_NOT_AVAILABLE"
  | "REWARD_EXPIRED"
  | "REWARD_OWNERSHIP_MISMATCH"
  | "DISCOUNT_STACKING_NOT_ALLOWED"
  | "WELCOME_REWARD_ALREADY_ISSUED"
  | "WELCOME_REWARD_NOT_ELIGIBLE"
  | "INSUFFICIENT_STAMPS"
  | "INVALID_FINANCIAL_AMOUNT"
  | "INVALID_REWARD_TERMS"
  | "REQUIRES_OWNER_REVIEW";

// Consistent result format for loyalty operations.
export type LoyaltyResult<T> =
  | {
      success: true;
      data: T;
    }
  | {
      success: false;
      reason: LoyaltyFailureReason;
      message: string;
    };

// A finalized service, add-on or other sale item.
// Customer attribution must be resolved by the server.
export type LoyaltyPurchaseItem = {
  itemId: number | null;
  itemType: string;
  customerId: number | null;
  amount: number;
};

// Customer-specific purchase calculation.
// All monetary values are whole Colombian pesos.
export type LoyaltyPurchaseSummary = {
  customerId: number;
  eligibleSubtotal: number;
  excludedSubtotal: number;
  allocatedRegularDiscount: number;
  allocatedLoyaltyDiscount: number;
  finalEligibleAmount: number;
};

// Immutable discount terms captured when a reward is issued.
export type LoyaltyDiscountTerms = {
  discountPercent: number;
  maximumDiscount: number;
  minimumPurchase: number;
  protectTechnicianCommissions: boolean;
};

// Calculated financial impact of applying a reward.
export type LoyaltyDiscountCalculation = {
  eligibleSubtotal: number;
  discountPercent: number;
  maximumDiscount: number;
  minimumPurchase: number;
  discountAmount: number;
  finalEligibleAmount: number;
  protectedCommissionBaseAmount: number;
};

// Input for evaluating an automatic stamp.
export type LoyaltyStampEligibilityInput = {
  program: LoyaltyProgramConfig;
  member: LoyaltyMemberRecord;
  customerId: number;
  saleId: number;
  visitDate: string;
  saleCompleted: boolean;
  purchase: LoyaltyPurchaseSummary;
  alreadyEarnedStampForDay: boolean;
  usedLoyaltyReward: boolean;
};

// Input for evaluating a reward redemption.
export type LoyaltyRedemptionEligibilityInput = {
  program: LoyaltyProgramConfig;
  member: LoyaltyMemberRecord;
  reward: LoyaltyRewardRecord;
  customerId: number;
  eligibleSubtotal: number;
  regularDiscountTotal: number;
  alreadyRedeemedRewardForDay: boolean;
  now: Date;
};

// Current customer loyalty progress.
export type LoyaltyMemberProgress = {
  availableStamps: number;
  requiredStamps: number;
  remainingStamps: number;
  progressPercent: number;
  availableRewards: number;
  lastQualifyingVisitAt: Date | null;
  stampExpirationAt: Date | null;
};

// Historical import eligibility summary.
export type LoyaltyHistoricalImportSummary = {
  windowStart: string;
  windowEnd: string;
  customersEvaluated: number;
  salesEvaluated: number;
  qualifyingVisits: number;
  skippedVisits: number;
  ambiguousSales: number;
  potentialRewards: number;
};
