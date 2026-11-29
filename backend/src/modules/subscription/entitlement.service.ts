import { controlDb } from "@/lib/control-prisma";
import { redis } from "@/lib/redis";
import { logger } from "@/lib/logger";
import { AppError } from "@/middlewares/error-handler";
import {
  ADDON_GRACE_DAYS,
  DAY_MS,
  FeatureKey,
  GRACE_DAYS,
  LOCK_AFTER_DAYS,
  PURGE_BUFFER_DAYS,
} from "@/modules/subscription/subscription.constants";

// What an org may do right now.
//   full       — everything its plan includes
//   grace      — same as full, but a renewal is overdue (show a banner)
//   read_only  — GETs only (view/export); writes get 402
//   locked     — only the subscription/billing routes; everything else 402
//   suspended  — suspended/cancelled/deleted by the platform; nothing works
export type AccessState = "full" | "grace" | "read_only" | "locked" | "suspended";

// The raw, time-independent facts — this is what's cached. The access state
// is recomputed from them on every call, so a cached entry can never keep an
// org on "full" past the instant its trial or paid period ends.
interface EntitlementFacts {
  organizationId: string;
  orgStatus: string;
  deleted: boolean;
  planCode: string | null;
  planName: string | null;
  features: string[];
  storageLimitBytes: string | null;
  manualExtraStorageBytes: string;
  whatsappPerMonth: number;
  smsPerMonth: number;
  trialEndsAt: string | null;
  subscription: {
    status: string;
    paidThrough: string | null;
    manual: boolean;
    cancelAtPeriodEnd: boolean;
  } | null;
  addons: { kind: string; unitAmount: string; quantity: number; status: string; paidThrough: string | null }[];
}

export interface Entitlements {
  organizationId: string;
  accessState: AccessState;
  planCode: string | null;
  planName: string | null;
  features: string[];
  isTrial: boolean;
  trialEndsAt: Date | null;
  paidThrough: Date | null;
  cancelAtPeriodEnd: boolean;
  // When access becomes read-only / locked and when the data is wiped, if
  // nothing is paid. Null when not applicable (e.g. manual subscription).
  readOnlyAt: Date | null;
  lockedAt: Date | null;
  purgeAt: Date | null;
  limits: {
    // Null = unlimited.
    storageBytes: bigint | null;
    whatsappPerMonth: number;
    smsPerMonth: number;
  };
}

const CACHE_TTL_SECONDS = 60;
const cacheKey = (organizationId: string) => `entitlements:${organizationId}`;

async function loadFacts(organizationId: string): Promise<EntitlementFacts> {
  const organization = await controlDb.organization.findUnique({
    where: { id: organizationId },
    include: {
      plan: true,
      subscription: true,
      addons: { include: { addon: true } },
    },
  });
  if (!organization) {
    throw new AppError("Organization not found", 404);
  }

  const { plan, subscription } = organization;
  return {
    organizationId,
    orgStatus: organization.status,
    deleted: organization.deletedAt !== null,
    planCode: plan?.code ?? null,
    planName: plan?.name ?? null,
    features: plan?.features ?? [],
    storageLimitBytes: plan ? (plan.storageLimitBytes?.toString() ?? null) : "0",
    manualExtraStorageBytes: organization.extraStorageBytes.toString(),
    whatsappPerMonth: plan?.whatsappMessagesPerMonth ?? 0,
    smsPerMonth: plan?.smsMessagesPerMonth ?? 0,
    trialEndsAt: organization.trialEndsAt?.toISOString() ?? null,
    subscription: subscription && {
      status: subscription.status,
      paidThrough: subscription.paidThrough?.toISOString() ?? null,
      manual: subscription.razorpaySubscriptionId === null,
      cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
    },
    addons: organization.addons.map((a) => ({
      kind: a.addon.kind,
      unitAmount: a.addon.unitAmount.toString(),
      quantity: a.quantity,
      status: a.status,
      paidThrough: a.paidThrough?.toISOString() ?? null,
    })),
  };
}

const addDays = (date: Date, days: number) => new Date(date.getTime() + days * DAY_MS);
const toDate = (iso: string | null) => (iso ? new Date(iso) : null);

// Pure: the same facts and clock always give the same answer, which is what
// makes the state machine testable without a database.
export function computeEntitlements(facts: EntitlementFacts, now: Date = new Date()): Entitlements {
  const sub = facts.subscription;
  const trialEndsAt = toDate(facts.trialEndsAt);
  const paidThrough = toDate(sub?.paidThrough ?? null);

  let accessState: AccessState;
  let isTrial = false;
  let readOnlyAt: Date | null = null;
  let lockedAt: Date | null = null;

  const manualForever = sub !== null && sub.manual && sub.status === "active" && paidThrough === null;

  if (facts.deleted || facts.orgStatus === "suspended" || facts.orgStatus === "cancelled") {
    accessState = "suspended";
  } else if (manualForever) {
    accessState = "full";
  } else if (paidThrough) {
    // Has paid at least once: access is driven purely by the paid-through
    // date. A pending checkout, a cancellation or a failed renewal never
    // changes it — only a captured payment (webhook) moves it forward.
    readOnlyAt = addDays(paidThrough, GRACE_DAYS);
    lockedAt = addDays(paidThrough, LOCK_AFTER_DAYS);
    if (now < paidThrough) accessState = "full";
    else if (now < readOnlyAt) accessState = "grace";
    else if (now < lockedAt) accessState = "read_only";
    else accessState = "locked";
  } else {
    // Never paid: the free trial.
    isTrial = true;
    lockedAt = trialEndsAt;
    accessState = trialEndsAt && now < trialEndsAt ? "full" : "locked";
  }

  let storageBytes: bigint | null = null;
  if (facts.storageLimitBytes !== null) {
    storageBytes = BigInt(facts.storageLimitBytes) + BigInt(facts.manualExtraStorageBytes);
    for (const addon of facts.addons) {
      if (addon.kind !== "storage" || !isAddonInForce(addon, now)) continue;
      storageBytes += BigInt(addon.unitAmount) * BigInt(addon.quantity);
    }
  }

  return {
    organizationId: facts.organizationId,
    accessState,
    planCode: facts.planCode,
    planName: facts.planName,
    features: facts.features,
    isTrial,
    trialEndsAt,
    paidThrough,
    cancelAtPeriodEnd: sub?.cancelAtPeriodEnd ?? false,
    readOnlyAt,
    lockedAt,
    purgeAt: lockedAt ? addDays(lockedAt, PURGE_BUFFER_DAYS) : null,
    limits: { storageBytes, whatsappPerMonth: facts.whatsappPerMonth, smsPerMonth: facts.smsPerMonth },
  };
}

// An add-on counts while it's paid up (plus a short grace for Razorpay's
// retries). A pending one (checkout not paid) never counts.
function isAddonInForce(addon: EntitlementFacts["addons"][number], now: Date): boolean {
  if (addon.status === "pending") return false;
  if (addon.paidThrough === null) return addon.status === "active"; // manual grant
  return now < addDays(new Date(addon.paidThrough), ADDON_GRACE_DAYS);
}

async function getFacts(organizationId: string): Promise<EntitlementFacts> {
  try {
    const cached = await redis.get(cacheKey(organizationId));
    if (cached) return JSON.parse(cached) as EntitlementFacts;
  } catch (err) {
    logger.warn(`Entitlement cache read failed: ${(err as Error).message}`);
  }

  const facts = await loadFacts(organizationId);
  redis
    .set(cacheKey(organizationId), JSON.stringify(facts), "EX", CACHE_TTL_SECONDS)
    .catch((err) => logger.warn(`Entitlement cache write failed: ${err.message}`));
  return facts;
}

async function get(organizationId: string, now: Date = new Date()): Promise<Entitlements> {
  return computeEntitlements(await getFacts(organizationId), now);
}

// Skips the cache — for decisions that must see a change made a moment ago
// (purging data, webhook follow-ups).
async function getFresh(organizationId: string, now: Date = new Date()): Promise<Entitlements> {
  return computeEntitlements(await loadFacts(organizationId), now);
}

// Call after anything that changes plan, subscription, add-ons, trial or org
// status. Best-effort: the entry expires in 60s regardless.
async function invalidate(organizationId: string): Promise<void> {
  await redis.del(cacheKey(organizationId)).catch((err) => logger.warn(`Entitlement cache invalidate failed: ${err.message}`));
}

function hasFeature(entitlements: Entitlements, feature: FeatureKey): boolean {
  return entitlements.features.includes(feature);
}

export const entitlementService = { get, getFresh, invalidate, hasFeature };
