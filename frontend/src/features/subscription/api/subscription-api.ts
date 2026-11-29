import { api } from "@/lib/axios";

/** What an org may do right now (backend: entitlement.service.ts). */
export type AccessState = "full" | "grace" | "read_only" | "locked" | "suspended";

export type PlanCode = "free" | "pro" | "pro_plus";

/** GET /subscription/entitlements — every role. */
export type Entitlements = {
  accessState: AccessState;
  planCode: PlanCode | null;
  planName: string | null;
  /** Feature flags the plan includes, e.g. "analytics". */
  features: string[];
  isTrial: boolean;
  trialEndsAt: string | null;
  paidThrough: string | null;
  cancelAtPeriodEnd: boolean;
  readOnlyAt: string | null;
  lockedAt: string | null;
  purgeAt: string | null;
  limits: {
    /** Bytes as a string (BigInt on the server); null is unlimited. */
    storageBytes: string | null;
    whatsappPerMonth: number;
    smsPerMonth: number;
  };
};

/** One plan in a region's price book. */
export type CatalogPlan = {
  code: PlanCode;
  name: string;
  features: string[];
  storageLimitBytes: string | null;
  whatsappMessagesPerMonth: number;
  smsMessagesPerMonth: number;
  trialDays: number | null;
  prices: { interval: "monthly" | "yearly"; amount: string }[];
};

export type CatalogAddon = {
  code: string;
  name: string;
  kind: "storage" | "whatsapp" | "sms";
  billing: "recurring" | "one_time";
  unitAmount: string;
  validityDays: number | null;
  price: string;
};

/** GET /pricing (public) and GET /subscription/plans. */
export type PriceCatalog = {
  region: { code: string; name: string; currency: string };
  plans: CatalogPlan[];
  addons: CatalogAddon[];
};

type MessageUsage = { used: number; allowance: number; credits: number };

/** GET /subscription — Org Admin. */
export type SubscriptionOverview = {
  accessState: AccessState;
  plan: { code: PlanCode | null; name: string | null; features: string[] };
  isTrial: boolean;
  trialEndsAt: string | null;
  paidThrough: string | null;
  cancelAtPeriodEnd: boolean;
  readOnlyAt: string | null;
  lockedAt: string | null;
  purgeAt: string | null;
  region: { code: string; currency: string } | null;
  subscription: {
    status: "pending" | "active" | "past_due" | "cancelled";
    plan: { code: PlanCode | null; name: string };
    currency: string;
    amount: string;
    managedBy: "razorpay" | "support";
  } | null;
  usage: {
    storage: { usedBytes: string; limitBytes: string | null };
    messages: { periodStart: string; whatsapp: MessageUsage; sms: MessageUsage };
  };
  addons: {
    id: string;
    code: string;
    name: string;
    quantity: number;
    status: string;
    paidThrough: string | null;
    cancelAtPeriodEnd: boolean;
  }[];
};

/** What Razorpay Checkout needs to open. */
export type CheckoutSession = {
  razorpaySubscriptionId: string;
  razorpayKeyId: string | undefined;
  shortUrl: string | null;
};

export const subscriptionApi = {
  entitlements: () =>
    api
      .get<{ data: Entitlements }>("/subscription/entitlements")
      .then((res) => res.data.data),

  overview: () =>
    api.get<{ data: SubscriptionOverview }>("/subscription").then((res) => res.data.data),

  plans: () =>
    api.get<{ data: PriceCatalog }>("/subscription/plans").then((res) => res.data.data),

  /** Public. `country` is only a hint; the price an org pays is fixed by its registered country. */
  publicPricing: (country?: string) =>
    api
      .get<{ data: PriceCatalog }>("/pricing", { params: country ? { country } : undefined })
      .then((res) => res.data.data),

  checkout: (planCode: Exclude<PlanCode, "free">) =>
    api
      .post<{ data: CheckoutSession }>("/subscription/checkout", { planCode })
      .then((res) => res.data.data),

  changePlan: (planCode: Exclude<PlanCode, "free">) =>
    api
      .post<{ data: { plan: PlanCode; effective: "now" | "cycle_end" } }>(
        "/subscription/change-plan",
        { planCode },
      )
      .then((res) => res.data.data),

  /** Recurring add-ons open Razorpay Checkout like a plan; returns the subscription to pay. */
  buyAddon: (addonCode: string, quantity: number) =>
    api
      .post<{ data: CheckoutSession }>("/subscription/addons", { addonCode, quantity })
      .then((res) => res.data.data),

  cancel: () =>
    api
      .post<{ data: { paidThrough: string | null } }>("/subscription/cancel")
      .then((res) => res.data.data),
};
