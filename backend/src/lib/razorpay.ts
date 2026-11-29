import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/config/env";
import { logger } from "@/lib/logger";
import { AppError } from "@/middlewares/error-handler";

// Thin wrapper over the Razorpay REST API — the only file that talks to
// Razorpay. Plain fetch rather than the SDK: we use five endpoints.
// Amounts crossing this boundary are in minor units (paise/cents).

const BASE_URL = "https://api.razorpay.com/v1";

// Every currency we price in (see pricing_regions) has 2 decimal places.
export function toMinorUnits(amount: { toString(): string }): number {
  return Math.round(Number(amount.toString()) * 100);
}

export function fromMinorUnits(amount: number): string {
  return (amount / 100).toFixed(2);
}

function isConfigured(): boolean {
  return Boolean(env.razorpay.keyId && env.razorpay.keySecret);
}

async function request<T>(method: "GET" | "POST" | "PATCH", path: string, body?: unknown): Promise<T> {
  if (!isConfigured()) {
    throw new AppError("Online payments are not configured yet", 503);
  }
  const auth = Buffer.from(`${env.razorpay.keyId}:${env.razorpay.keySecret}`).toString("base64");
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: { description?: string } };
  if (!res.ok) {
    // Razorpay's message can mention account config; log it, don't echo it.
    logger.error(`Razorpay ${method} ${path} failed (${res.status}): ${json.error?.description ?? "unknown error"}`);
    throw new AppError("Payment provider request failed. Please try again.", 502);
  }
  return json as T;
}

export type RazorpayNotes = Record<string, string>;

export interface RazorpaySubscriptionEntity {
  id: string;
  plan_id: string;
  status: string;
  quantity?: number;
  current_start: number | null;
  current_end: number | null;
  short_url?: string;
  notes?: RazorpayNotes | [];
}

function createPlan(input: { name: string; amount: number; currency: string; notes?: RazorpayNotes }) {
  return request<{ id: string }>("POST", "/plans", {
    period: "monthly",
    interval: 1,
    item: { name: input.name, amount: input.amount, currency: input.currency },
    notes: input.notes,
  });
}

// total_count is required by Razorpay: 120 monthly cycles = 10 years,
// effectively "until cancelled".
function createSubscription(input: { planId: string; quantity?: number; notes: RazorpayNotes }) {
  return request<RazorpaySubscriptionEntity>("POST", "/subscriptions", {
    plan_id: input.planId,
    total_count: 120,
    quantity: input.quantity ?? 1,
    customer_notify: 1,
    notes: input.notes,
  });
}

function updateSubscription(
  id: string,
  input: { planId?: string; quantity?: number; scheduleChangeAt: "now" | "cycle_end" },
) {
  return request<RazorpaySubscriptionEntity>("PATCH", `/subscriptions/${id}`, {
    ...(input.planId && { plan_id: input.planId }),
    ...(input.quantity !== undefined && { quantity: input.quantity }),
    schedule_change_at: input.scheduleChangeAt,
    customer_notify: 1,
  });
}

function cancelSubscription(id: string, atCycleEnd: boolean) {
  return request<RazorpaySubscriptionEntity>("POST", `/subscriptions/${id}/cancel`, {
    cancel_at_cycle_end: atCycleEnd ? 1 : 0,
  });
}

function createOrder(input: { amount: number; currency: string; receipt: string; notes: RazorpayNotes }) {
  return request<{ id: string; amount: number; currency: string }>("POST", "/orders", input);
}

// Razorpay signs the exact raw request body with the webhook secret
// (HMAC-SHA256, hex) — which is why the webhook route is mounted before
// express.json().
function verifyWebhookSignature(rawBody: Buffer, signature: string | undefined): boolean {
  if (!env.razorpay.webhookSecret || !signature) return false;
  const expected = createHmac("sha256", env.razorpay.webhookSecret).update(rawBody).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const razorpay = {
  isConfigured,
  keyId: () => env.razorpay.keyId,
  createPlan,
  createSubscription,
  updateSubscription,
  cancelSubscription,
  createOrder,
  verifyWebhookSignature,
};
