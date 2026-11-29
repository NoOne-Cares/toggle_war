import { Prisma } from "@/generated/control-client";
import { controlDb } from "@/lib/control-prisma";
import { getTenantDb } from "@/lib/tenant-db";
import { razorpay, toMinorUnits } from "@/lib/razorpay";
import { getMessageUsage } from "@/lib/message-quota";
import { AppError } from "@/middlewares/error-handler";
import { auditService } from "@/modules/audit/audit.service";
import { entitlementService } from "@/modules/subscription/entitlement.service";
import { pricingService } from "@/modules/subscription/pricing.service";
import { DAY_MS, PLAN_CODES } from "@/modules/subscription/subscription.constants";

type ControlTx = Prisma.TransactionClient;

// Fields for organization.create at registration: the free plan, its trial
// window and the org's pricing region (fixed from here on).
async function trialFieldsForNewOrganization(countryCode: string | undefined, now: Date = new Date()) {
  const freePlan = await controlDb.plan.findUnique({ where: { code: PLAN_CODES.free } });
  if (!freePlan) throw new AppError("Free plan is not configured", 500);
  // organizations.country_code defaults to IN when registration omits it.
  const region = await pricingService.resolveRegion(countryCode ?? "IN");
  return {
    planId: freePlan.id,
    pricingRegionId: region.id,
    trialEndsAt: new Date(now.getTime() + (freePlan.trialDays ?? 30) * DAY_MS),
  };
}

async function audit(organizationId: string, action: string, entityId: string | null, metadata: Record<string, unknown>) {
  const tenantDb = await getTenantDb(organizationId);
  await auditService.record(tenantDb, { organizationId, action, entityType: "subscription", entityId, metadata });
}

// What the app shell needs on every page, for every role: the plan's feature
// flags and where the org stands. No prices or billing details.
async function getEntitlements(organizationId: string) {
  const e = await entitlementService.get(organizationId);
  return {
    accessState: e.accessState,
    planCode: e.planCode,
    planName: e.planName,
    features: e.features,
    isTrial: e.isTrial,
    trialEndsAt: e.trialEndsAt,
    paidThrough: e.paidThrough,
    cancelAtPeriodEnd: e.cancelAtPeriodEnd,
    readOnlyAt: e.readOnlyAt,
    lockedAt: e.lockedAt,
    purgeAt: e.purgeAt,
    limits: {
      storageBytes: e.limits.storageBytes?.toString() ?? null,
      whatsappPerMonth: e.limits.whatsappPerMonth,
      smsPerMonth: e.limits.smsPerMonth,
    },
  };
}

async function getOverview(organizationId: string) {
  const [organization, entitlements, messages] = await Promise.all([
    controlDb.organization.findUnique({
      where: { id: organizationId },
      select: {
        storageUsedBytes: true,
        pricingRegion: { select: { code: true, currency: true } },
        subscription: { include: { plan: { select: { code: true, name: true } } } },
        addons: { include: { addon: { select: { code: true, name: true, kind: true } } } },
      },
    }),
    entitlementService.getFresh(organizationId),
    getMessageUsage(organizationId),
  ]);
  if (!organization) throw new AppError("Organization not found", 404);

  const { subscription } = organization;
  return {
    accessState: entitlements.accessState,
    plan: { code: entitlements.planCode, name: entitlements.planName, features: entitlements.features },
    isTrial: entitlements.isTrial,
    trialEndsAt: entitlements.trialEndsAt,
    paidThrough: entitlements.paidThrough,
    cancelAtPeriodEnd: entitlements.cancelAtPeriodEnd,
    readOnlyAt: entitlements.readOnlyAt,
    lockedAt: entitlements.lockedAt,
    purgeAt: entitlements.purgeAt,
    region: organization.pricingRegion,
    subscription: subscription && {
      status: subscription.status,
      plan: subscription.plan,
      currency: subscription.currency,
      amount: subscription.amount.toString(),
      managedBy: subscription.razorpaySubscriptionId ? "razorpay" : "support",
    },
    usage: {
      storage: {
        usedBytes: organization.storageUsedBytes.toString(),
        limitBytes: entitlements.limits.storageBytes?.toString() ?? null,
      },
      messages,
    },
    addons: organization.addons.map((a) => ({
      id: a.id,
      code: a.addon.code,
      name: a.addon.name,
      quantity: a.quantity,
      status: a.status,
      paidThrough: a.paidThrough,
      cancelAtPeriodEnd: a.cancelAtPeriodEnd,
    })),
  };
}

async function findSellablePrice(organizationId: string, planCode: string) {
  if (planCode === PLAN_CODES.free) {
    throw new AppError("The free plan can't be purchased", 400);
  }
  const region = await pricingService.regionForOrganization(organizationId);
  const plan = await controlDb.plan.findFirst({
    where: { code: planCode, isActive: true },
    include: { prices: { where: { regionId: region.id, interval: "monthly", isActive: true } } },
  });
  const price = plan?.prices[0];
  if (!plan || !price) throw new AppError("Plan not found", 404);
  if (!price.razorpayPlanId) {
    throw new AppError("This plan isn't available for online payment in your region yet", 503);
  }
  return { plan, price, razorpayPlanId: price.razorpayPlanId };
}

// Starts a Razorpay subscription for the chosen plan. Nothing about the
// org's access changes here — the frontend opens Razorpay Checkout with the
// returned id, and only the webhook (payment captured) activates the plan.
async function createCheckout(organizationId: string, planCode: string) {
  const existing = await controlDb.subscription.findUnique({ where: { organizationId } });
  if (existing && !existing.razorpaySubscriptionId && existing.status === "active") {
    throw new AppError("Your plan is managed by our support team — please contact them to change it", 409);
  }
  if (existing?.razorpaySubscriptionId && (existing.status === "active" || existing.status === "past_due")) {
    throw new AppError("You already have a running subscription — change plan instead", 409);
  }

  const { plan, price, razorpayPlanId } = await findSellablePrice(organizationId, planCode);
  const rzSubscription = await razorpay.createSubscription({
    planId: razorpayPlanId,
    notes: { organizationId, kind: "plan" },
  });

  // Reuses the org's one row; keeps any previous paidThrough, so starting a
  // new checkout never shortens time already paid for.
  await controlDb.subscription.upsert({
    where: { organizationId },
    create: {
      organizationId,
      planId: plan.id,
      status: "pending",
      currency: (await pricingService.regionForOrganization(organizationId)).currency,
      amount: price.amount,
      razorpaySubscriptionId: rzSubscription.id,
    },
    update: {
      planId: plan.id,
      status: "pending",
      amount: price.amount,
      razorpaySubscriptionId: rzSubscription.id,
      pendingPlanId: null,
      cancelAtPeriodEnd: false,
    },
  });
  await audit(organizationId, "subscription.checkout", null, { plan: plan.code, amount: price.amount.toString() });

  return {
    razorpaySubscriptionId: rzSubscription.id,
    razorpayKeyId: razorpay.keyId(),
    shortUrl: rzSubscription.short_url ?? null,
  };
}

// Upgrade applies now, downgrade at the end of the paid cycle. Either way
// the local plan only changes when Razorpay reports the subscription on the
// new plan (webhook) — this call just asks for it.
async function changePlan(organizationId: string, planCode: string) {
  const subscription = await controlDb.subscription.findUnique({ where: { organizationId }, include: { plan: true } });
  if (!subscription?.razorpaySubscriptionId || subscription.status !== "active") {
    throw new AppError("No active subscription to change — start a checkout instead", 409);
  }
  if (subscription.plan.code === planCode) {
    throw new AppError("You're already on this plan", 400);
  }

  const { plan, price, razorpayPlanId } = await findSellablePrice(organizationId, planCode);
  const isUpgrade = price.amount.greaterThan(subscription.amount);

  await razorpay.updateSubscription(subscription.razorpaySubscriptionId, {
    planId: razorpayPlanId,
    scheduleChangeAt: isUpgrade ? "now" : "cycle_end",
  });
  await controlDb.subscription.update({ where: { organizationId }, data: { pendingPlanId: plan.id } });
  await audit(organizationId, "subscription.change", subscription.id, {
    from: subscription.plan.code,
    to: plan.code,
    effective: isUpgrade ? "now" : "cycle_end",
  });

  return { plan: plan.code, effective: isUpgrade ? "now" : "cycle_end" };
}

// Stops renewal; access continues to paidThrough, then follows the normal
// grace → read-only → locked timeline.
async function cancel(organizationId: string) {
  const subscription = await controlDb.subscription.findUnique({ where: { organizationId } });
  if (!subscription?.razorpaySubscriptionId || subscription.status === "cancelled") {
    throw new AppError("No active subscription to cancel", 409);
  }
  await razorpay.cancelSubscription(subscription.razorpaySubscriptionId, true);
  await controlDb.subscription.update({ where: { organizationId }, data: { cancelAtPeriodEnd: true } });
  await entitlementService.invalidate(organizationId);
  await audit(organizationId, "subscription.cancel", subscription.id, { paidThrough: subscription.paidThrough });
  return { paidThrough: subscription.paidThrough };
}

async function findSellableAddon(organizationId: string, addonCode: string) {
  const entitlements = await entitlementService.get(organizationId);
  if (entitlements.isTrial || entitlements.planCode === PLAN_CODES.free) {
    throw new AppError("Add-ons are available on Pro and Pro+ — upgrade first", 403);
  }
  const region = await pricingService.regionForOrganization(organizationId);
  const addon = await controlDb.addon.findFirst({
    where: { code: addonCode, isActive: true },
    include: { prices: { where: { regionId: region.id, isActive: true } } },
  });
  const price = addon?.prices[0];
  if (!addon || !price) throw new AppError("Add-on not found", 404);
  return { addon, price, region };
}

// Recurring add-ons (storage) are their own Razorpay subscription with a
// quantity; one-time packs (messages) are a Razorpay order. As with plans,
// the quota is granted only by the webhook once payment is captured.
async function buyAddon(organizationId: string, addonCode: string, quantity: number) {
  const { addon, price, region } = await findSellableAddon(organizationId, addonCode);

  if (addon.billing === "one_time") {
    const order = await razorpay.createOrder({
      amount: toMinorUnits(price.amount) * quantity,
      currency: region.currency,
      receipt: `addon-${Date.now()}`,
      notes: { organizationId, kind: "credit", addonId: addon.id, quantity: String(quantity) },
    });
    await audit(organizationId, "addon.checkout", null, { addon: addon.code, quantity });
    return { razorpayOrderId: order.id, amount: order.amount, currency: order.currency, razorpayKeyId: razorpay.keyId() };
  }

  if (!price.razorpayPlanId) {
    throw new AppError("This add-on isn't available for online payment in your region yet", 503);
  }

  const existing = await controlDb.subscriptionAddon.findUnique({
    where: { organizationId_addonId: { organizationId, addonId: addon.id } },
  });

  // Already running: change the quantity on the same Razorpay subscription.
  // More units apply now, fewer at the end of the cycle.
  if (existing?.razorpaySubscriptionId && existing.status === "active") {
    if (existing.quantity === quantity) throw new AppError(`You already have ${quantity} of this add-on`, 400);
    await razorpay.updateSubscription(existing.razorpaySubscriptionId, {
      quantity,
      scheduleChangeAt: quantity > existing.quantity ? "now" : "cycle_end",
    });
    await audit(organizationId, "addon.quantity_change", existing.id, {
      addon: addon.code,
      from: existing.quantity,
      to: quantity,
    });
    return { razorpaySubscriptionId: existing.razorpaySubscriptionId, razorpayKeyId: razorpay.keyId(), shortUrl: null };
  }

  const rzSubscription = await razorpay.createSubscription({
    planId: price.razorpayPlanId,
    quantity,
    notes: { organizationId, kind: "addon", addonId: addon.id },
  });
  await controlDb.subscriptionAddon.upsert({
    where: { organizationId_addonId: { organizationId, addonId: addon.id } },
    create: {
      organizationId,
      addonId: addon.id,
      quantity,
      status: "pending",
      currency: region.currency,
      unitPrice: price.amount,
      razorpaySubscriptionId: rzSubscription.id,
    },
    update: {
      quantity,
      status: "pending",
      unitPrice: price.amount,
      razorpaySubscriptionId: rzSubscription.id,
      cancelAtPeriodEnd: false,
    },
  });
  await audit(organizationId, "addon.checkout", null, { addon: addon.code, quantity });

  return {
    razorpaySubscriptionId: rzSubscription.id,
    razorpayKeyId: razorpay.keyId(),
    shortUrl: rzSubscription.short_url ?? null,
  };
}

async function cancelAddon(organizationId: string, subscriptionAddonId: string) {
  const row = await controlDb.subscriptionAddon.findFirst({ where: { id: subscriptionAddonId, organizationId } });
  if (!row) throw new AppError("Add-on not found", 404);
  if (!row.razorpaySubscriptionId || row.status === "cancelled") {
    throw new AppError("This add-on isn't active", 409);
  }
  await razorpay.cancelSubscription(row.razorpaySubscriptionId, true);
  await controlDb.subscriptionAddon.update({ where: { id: row.id }, data: { cancelAtPeriodEnd: true } });
  await audit(organizationId, "addon.cancel", row.id, { paidThrough: row.paidThrough });
  return { paidThrough: row.paidThrough };
}

async function listInvoices(organizationId: string) {
  const invoices = await controlDb.billingInvoice.findMany({
    where: { organizationId },
    orderBy: { createdAt: "desc" },
  });
  return invoices.map((i) => ({ ...i, amount: i.amount.toString() }));
}

// ---------------------------------------------------------------------
// Super-admin (back-office) operations. All write a platform audit row in
// the caller (admin.service.ts) — these only change state.
// ---------------------------------------------------------------------

// Grants a plan without Razorpay: comps, enterprise deals, bank transfer.
// paidThrough null = never expires. Refuses while a Razorpay subscription
// is running, so there's only ever one source of truth for billing.
async function assignManualPlan(
  tx: ControlTx,
  organizationId: string,
  planId: string,
  paidThrough: Date | null,
  now: Date = new Date(),
) {
  const plan = await tx.plan.findUnique({ where: { id: planId } });
  if (!plan || !plan.isActive || !plan.code) throw new AppError("Plan not found", 404);

  const existing = await tx.subscription.findUnique({ where: { organizationId } });
  if (existing?.razorpaySubscriptionId && existing.status !== "cancelled") {
    throw new AppError("This organization pays through Razorpay — cancel that subscription first", 409);
  }

  if (plan.code === PLAN_CODES.free) {
    if (existing) await tx.subscription.delete({ where: { organizationId } });
    const organization = await tx.organization.findUniqueOrThrow({ where: { id: organizationId } });
    return tx.organization.update({
      where: { id: organizationId },
      data: {
        planId,
        trialEndsAt: organization.trialEndsAt ?? new Date(now.getTime() + (plan.trialDays ?? 30) * DAY_MS),
      },
      include: { plan: true },
    });
  }

  const organization = await tx.organization.findUniqueOrThrow({
    where: { id: organizationId },
    include: { pricingRegion: true },
  });
  const price = organization.pricingRegionId
    ? await tx.planPrice.findFirst({ where: { planId, regionId: organization.pricingRegionId, interval: "monthly" } })
    : null;

  const data = {
    planId,
    status: "active" as const,
    currency: organization.pricingRegion?.currency ?? "INR",
    amount: price?.amount ?? plan.priceMonthly,
    paidThrough,
    razorpaySubscriptionId: null,
    pendingPlanId: null,
    cancelAtPeriodEnd: false,
  };
  await tx.subscription.upsert({ where: { organizationId }, create: { organizationId, ...data }, update: data });
  return tx.organization.update({
    where: { id: organizationId },
    data: { planId, purgeAfter: null },
    include: { plan: true },
  });
}

export const subscriptionService = {
  trialFieldsForNewOrganization,
  getEntitlements,
  getOverview,
  createCheckout,
  changePlan,
  cancel,
  buyAddon,
  cancelAddon,
  listInvoices,
  assignManualPlan,
};
