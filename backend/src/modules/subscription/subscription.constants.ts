export const PLAN_CODES = {
  free: "free",
  pro: "pro",
  proPlus: "pro_plus",
} as const;

// Feature keys stored in plans.features. Core clinic modules aren't gated —
// only what a plan adds on top.
export const FEATURES = {
  analytics: "analytics",
  advancedBilling: "advanced_billing",
  dedicatedDb: "dedicated_db",
  prioritySupport: "priority_support",
} as const;

export type FeatureKey = (typeof FEATURES)[keyof typeof FEATURES];

// The feature-flag matrix, for docs and the frontend's plan cards. The
// database (plans.features) is what's enforced — this mirrors the seed in
// the add_subscriptions migration and must be kept in step with it.
//   free      — every core module, 30-day trial, 1 GB
//   pro       — every core module, 10 GB, add-ons
//   pro_plus  — pro + the flags below, 50 GB, larger message quota
export const PLAN_FEATURE_FLAGS: Record<(typeof PLAN_CODES)[keyof typeof PLAN_CODES], FeatureKey[]> = {
  free: [],
  pro: [],
  pro_plus: [FEATURES.analytics, FEATURES.advancedBilling, FEATURES.dedicatedDb, FEATURES.prioritySupport],
};

// Paid-plan timeline once paid_through passes without a renewal:
//   day 0 .. GRACE_DAYS              full access + banner
//   GRACE_DAYS .. LOCK_AFTER_DAYS    read-only (view/export, no writes)
//   LOCK_AFTER_DAYS ..               locked (Org Admin can only pay)
// and the data is wiped PURGE_BUFFER_DAYS after the lock.
export const GRACE_DAYS = 7;
export const LOCK_AFTER_DAYS = 30;

// The free trial locks the moment trial_ends_at passes (no grace), and is
// wiped this many days later.
export const PURGE_BUFFER_DAYS = 7;

// A recurring add-on keeps its quota this long past paid_through while
// Razorpay retries the renewal.
export const ADDON_GRACE_DAYS = 7;

export const DAY_MS = 24 * 60 * 60 * 1000;

// Error codes the frontend switches on (sent as `details.code`).
export const SUBSCRIPTION_ERRORS = {
  locked: "SUBSCRIPTION_LOCKED",
  readOnly: "SUBSCRIPTION_READ_ONLY",
  suspended: "ORGANIZATION_SUSPENDED",
  featureNotInPlan: "FEATURE_NOT_IN_PLAN",
  storageExceeded: "STORAGE_LIMIT_EXCEEDED",
  messageQuotaExceeded: "MESSAGE_QUOTA_EXCEEDED",
} as const;
