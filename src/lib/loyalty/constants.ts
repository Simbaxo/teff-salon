import { TEFF_TIME_ZONE } from "@/lib/datetime";

// Singleton identifier for the TEFF Rewards program.
export const LOYALTY_PROGRAM_ID = 1;

// Use TEFF's existing Colombia timezone configuration.
export const LOYALTY_TIME_ZONE = TEFF_TIME_ZONE;

// Initial program configuration.
// Once initialized, the database is the authoritative
// source of configurable business rules.
export const LOYALTY_DEFAULTS = Object.freeze({
  name: "TEFF Rewards",
  status: "DRAFT",

  // Stamp eligibility.
  minimumQualifyingPurchase: 60000,
  stampsRequired: 5,
  maximumStampsPerDay: 1,
  stampInactivityDays: 365,

  // Loyalty rewards.
  rewardDiscountPercent: 20,
  rewardMaximumDiscount: 40000,
  rewardMinimumPurchase: 60000,
  rewardValidityDays: 60,
  maximumRedemptionsPerDay: 1,

  // Welcome promotion.
  welcomeDiscountEnabled: true,
  welcomeDiscountPercent: 10,
  welcomeMaximumDiscount: 20000,
  welcomeMinimumPurchase: 60000,
  welcomeValidityDays: 30,

  // Financial policies.
  protectTechnicianCommissions: true,
  allowDiscountStacking: false,
  earnStampsOnRedemption: true,
  allowRewardAccumulation: true,

  // Historical visits.

  // Campaigns start unpaused so existing behavior is preserved.
  birthdayCampaignPaused: false,
  referralCampaignPaused: false,

  // Notifications.
  digitalNotificationsEnabled: true,
  whatsappNotificationsEnabled: true,

  version: 1,
} as const);

// Only actual beauty services and service add-ons
// contribute toward loyalty eligibility.
export const LOYALTY_ELIGIBLE_ITEM_TYPES = Object.freeze([
  "SERVICE",
  "ADDON",
] as const);

// Notification scheduling.
export const LOYALTY_NOTIFICATION_REMINDERS = Object.freeze({
  rewardFirstReminderDays: 7,
  rewardFinalReminderDays: 1,
  stampInactivityReminderDays: 30,
} as const);

// Proposed authentication security limits.
export const LOYALTY_AUTH_LIMITS = Object.freeze({
  otpLength: 6,
  otpValidityMinutes: 5,
  maximumVerificationAttempts: 5,
  minimumResendIntervalSeconds: 60,
  sessionValidityDays: 30,

  // Protect against OTP abuse and unexpected messaging costs.
  maximumRequestsPerPhonePerHour: 5,
  maximumRequestsPerIpPerHour: 15,
  maximumRequestsPerDay: 200,
} as const);
// Customer authentication must remain separate
// from the existing Auth.js staff session.
export const LOYALTY_SESSION_COOKIE_NAME = "teff_rewards_session";
