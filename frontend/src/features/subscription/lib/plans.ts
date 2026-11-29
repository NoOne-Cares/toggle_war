import type {
  AccessState,
  PlanCode,
  PriceCatalog,
} from "@/features/subscription/api/subscription-api";

/**
 * Feature flags, as the backend stores them on each plan (plans.features) and
 * enforces with requireFeature(). The UI only hides or explains; the server
 * is what actually refuses.
 */
export const FEATURES = {
  analytics: "analytics",
  advancedBilling: "advanced_billing",
  dedicatedDb: "dedicated_db",
  prioritySupport: "priority_support",
} as const;

export type FeatureFlag = (typeof FEATURES)[keyof typeof FEATURES];

/** Which tier first includes each flag, for upgrade prompts. */
export const FEATURE_TIER: Record<FeatureFlag, { plan: PlanCode; label: string }> = {
  analytics: { plan: "pro_plus", label: "Analytics and reports" },
  advanced_billing: { plan: "pro_plus", label: "Invoices and GST billing" },
  dedicated_db: { plan: "pro_plus", label: "A database of your own" },
  priority_support: { plan: "pro_plus", label: "Priority support" },
};

export const PLAN_NAMES: Record<PlanCode, string> = {
  free: "Free",
  pro: "Pro",
  pro_plus: "Pro+",
};

/**
 * How each tier is described on the pricing cards (landing page and the
 * billing settings page). Every line maps to a shipped feature or a flag
 * above; "Soon" marks a Pro+ flag whose feature isn't built yet.
 */
export const PLAN_COPY: Record<
  PlanCode,
  { tagline: string; intro?: string; lines: { text: string; soon?: boolean }[] }
> = {
  free: {
    tagline: "Try everything in Pro with your own patients.",
    lines: [
      { text: "Appointments, queue and patient records" },
      { text: "FDI dental chart and treatment plans" },
      { text: "Payments, refunds and lab cases" },
      { text: "Unlimited dentists and staff" },
    ],
  },
  pro: {
    tagline: "For a clinic that runs its whole day on Predent.",
    lines: [
      { text: "Everything in the free trial, with no time limit" },
      { text: "Clinic and dentist dashboards" },
      { text: "Extra storage when you need it" },
      { text: "WhatsApp and SMS reminder allowance" },
    ],
  },
  pro_plus: {
    tagline: "For groups that want the numbers and the headroom.",
    intro: "Everything in Pro, plus",
    lines: [
      { text: "Revenue, dues, doctor and lab analytics" },
      { text: "Five times the storage" },
      { text: "Four times the reminder allowance" },
      { text: "Priority support" },
      { text: "A database of your own on request" },
      { text: "Invoices and GST billing", soon: true },
    ],
  },
};

const GB = 1024 ** 3;

export function formatStorage(bytes: string | null | undefined): string {
  if (bytes == null) return "Unlimited";
  const gb = Number(bytes) / GB;
  if (gb >= 1) return `${Number.isInteger(gb) ? gb : gb.toFixed(1)} GB`;
  return `${Math.round(Number(bytes) / 1024 ** 2)} MB`;
}

/** A count with grouping, e.g. 2,000. */
export function formatCount(value: number): string {
  return new Intl.NumberFormat().format(value);
}

/** Whole units where the price has no paise or cents, e.g. ₹2,999 and $79. */
export function formatPrice(amount: string | number, currency: string): string {
  const value = Number(amount);
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : undefined, {
    style: "currency",
    currency,
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" }).format(
    new Date(iso),
  );
}

/** Whole days from now until `iso`, rounded up (0 when it has passed). */
export function daysUntil(iso: string | null | undefined): number {
  if (!iso) return 0;
  return Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000));
}

/**
 * Best guess at the visitor's country, only to pick which prices the public
 * page shows. India is detected from the timezone (many Indian browsers report
 * en-US); elsewhere the language region is used. The server falls back to its
 * default region when this is empty.
 */
export function guessCountry(): string | undefined {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (zone === "Asia/Kolkata" || zone === "Asia/Calcutta") return "IN";
    for (const locale of navigator.languages ?? []) {
      const region = new Intl.Locale(locale).maximize().region;
      if (region && /^[A-Z]{2}$/.test(region)) return region;
    }
  } catch {
    /* Intl.Locale unavailable */
  }
  return undefined;
}

/** Shown if /pricing can't be reached, so the page never shows an empty section. */
export const FALLBACK_CATALOG: PriceCatalog = {
  region: { code: "IN", name: "India", currency: "INR" },
  plans: [
    {
      code: "free",
      name: "Free",
      features: [],
      storageLimitBytes: String(GB),
      whatsappMessagesPerMonth: 100,
      smsMessagesPerMonth: 100,
      trialDays: 30,
      prices: [],
    },
    {
      code: "pro",
      name: "Pro",
      features: [],
      storageLimitBytes: String(10 * GB),
      whatsappMessagesPerMonth: 500,
      smsMessagesPerMonth: 500,
      trialDays: null,
      prices: [{ interval: "monthly", amount: "2999.00" }],
    },
    {
      code: "pro_plus",
      name: "Pro+",
      features: Object.values(FEATURES),
      storageLimitBytes: String(50 * GB),
      whatsappMessagesPerMonth: 2000,
      smsMessagesPerMonth: 2000,
      trialDays: null,
      prices: [{ interval: "monthly", amount: "4999.00" }],
    },
  ],
  addons: [
    {
      code: "storage_10gb",
      name: "Extra storage (10 GB)",
      kind: "storage",
      billing: "recurring",
      unitAmount: String(10 * GB),
      validityDays: null,
      price: "99.00",
    },
  ],
};

/** Copy for each access state: banner text in the app and toast text on a blocked request. */
export const ACCESS_COPY: Record<
  Exclude<AccessState, "full">,
  { title: string; admin: string; staff: string }
> = {
  grace: {
    title: "Payment overdue",
    admin: "We couldn't collect your subscription payment. Pay now to keep full access.",
    staff: "The clinic's subscription payment is overdue. Let your clinic owner know.",
  },
  read_only: {
    title: "Account is read only",
    admin: "Your payment is overdue, so changes are paused. You can still view and export records.",
    staff: "Changes are paused until the clinic's subscription is paid. Ask your clinic owner to renew.",
  },
  locked: {
    title: "Subscription ended",
    admin: "Choose a plan to unlock the clinic. Your data is kept until the date below.",
    staff: "The clinic's subscription has ended. Ask your clinic owner to choose a plan.",
  },
  suspended: {
    title: "Account suspended",
    admin: "This clinic's account has been suspended. Contact Predent support.",
    staff: "This clinic's account has been suspended. Contact your clinic owner.",
  },
};

export const BILLING_PATH = "/me/billing";
