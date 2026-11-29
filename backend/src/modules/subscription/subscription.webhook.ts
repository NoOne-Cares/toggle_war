import { createHash } from "node:crypto";
import { Prisma } from "@/generated/control-client";
import { controlDb } from "@/lib/control-prisma";
import { logger } from "@/lib/logger";
import { fromMinorUnits, razorpay, RazorpayNotes, RazorpaySubscriptionEntity } from "@/lib/razorpay";
import { AppError } from "@/middlewares/error-handler";
import { platformAuditService } from "@/modules/audit/platform-audit.service";
import { entitlementService } from "@/modules/subscription/entitlement.service";
import { DAY_MS } from "@/modules/subscription/subscription.constants";

type ControlTx = Prisma.TransactionClient;

interface RazorpayPaymentEntity {
  id: string;
  amount: number;
  currency: string;
  notes?: RazorpayNotes | [];
}

interface RazorpayOrderEntity {
  id: string;
  notes?: RazorpayNotes | [];
}

interface RazorpayEvent {
  event: string;
  payload: {
    subscription?: { entity: RazorpaySubscriptionEntity };
    payment?: { entity: RazorpayPaymentEntity };
    order?: { entity: RazorpayOrderEntity };
  };
}

// Razorpay sends notes as [] when empty.
const notesOf = (entity?: { notes?: RazorpayNotes | [] }): RazorpayNotes =>
  entity?.notes && !Array.isArray(entity.notes) ? entity.notes : {};

const fromUnix = (seconds: number | null | undefined) => (seconds ? new Date(seconds * 1000) : null);

// Only ever moves forward — an out-of-order older event can't shorten it.
const later = (a: Date | null, b: Date | null) => (a && b ? (a > b ? a : b) : (a ?? b));

// Events that mean a payment for the current cycle was captured.
const PAID_EVENTS = new Set(["subscription.activated", "subscription.charged", "subscription.resumed"]);

const STATUS_BY_EVENT: Record<string, "active" | "past_due" | "cancelled" | undefined> = {
  "subscription.activated": "active",
  "subscription.charged": "active",
  "subscription.resumed": "active",
  "subscription.pending": "past_due",
  "subscription.halted": "past_due",
  "subscription.cancelled": "cancelled",
  "subscription.completed": "cancelled",
};

async function recordInvoice(
  tx: ControlTx,
  organizationId: string,
  payment: RazorpayPaymentEntity | undefined,
  description: string,
  subscription?: RazorpaySubscriptionEntity,
) {
  if (!payment) return;
  await tx.billingInvoice.upsert({
    where: { razorpayPaymentId: payment.id },
    create: {
      organizationId,
      razorpayPaymentId: payment.id,
      razorpaySubscriptionId: subscription?.id ?? null,
      description,
      currency: payment.currency,
      amount: fromMinorUnits(payment.amount),
      periodStart: fromUnix(subscription?.current_start),
      periodEnd: fromUnix(subscription?.current_end),
    },
    update: {},
  });
}

async function handlePlanSubscription(tx: ControlTx, event: RazorpayEvent, entity: RazorpaySubscriptionEntity) {
  const row = await tx.subscription.findUnique({ where: { razorpaySubscriptionId: entity.id } });
  if (!row) {
    // An old subscription the org has since replaced — ignore.
    logger.warn(`Razorpay webhook for unknown plan subscription ${entity.id}`);
    return null;
  }

  // The plan is whatever Razorpay says the subscription is on now — this is
  // how upgrades and scheduled downgrades land locally.
  const price = await tx.planPrice.findUnique({ where: { razorpayPlanId: entity.plan_id } });
  const status = STATUS_BY_EVENT[event.event];
  const paid = PAID_EVENTS.has(event.event);

  await tx.subscription.update({
    where: { id: row.id },
    data: {
      ...(status && { status }),
      ...(paid && { paidThrough: later(row.paidThrough, fromUnix(entity.current_end)) }),
      ...(price && { planId: price.planId, amount: price.amount }),
      ...(price && price.planId === row.pendingPlanId && { pendingPlanId: null }),
    },
  });

  if (paid) {
    const organization = await tx.organization.findUniqueOrThrow({ where: { id: row.organizationId } });
    await tx.organization.update({
      where: { id: row.organizationId },
      data: {
        planId: price?.planId ?? row.planId,
        // Paying rescues an org already scheduled for a wipe.
        purgeAfter: null,
        ...(organization.status === "trial" && { status: "active" }),
      },
    });
    await recordInvoice(tx, row.organizationId, event.payload.payment?.entity, "Subscription", entity);
  } else if (price && row.status === "active") {
    await tx.organization.update({ where: { id: row.organizationId }, data: { planId: price.planId } });
  }

  return row.organizationId;
}

async function handleAddonSubscription(tx: ControlTx, event: RazorpayEvent, entity: RazorpaySubscriptionEntity) {
  const row = await tx.subscriptionAddon.findUnique({ where: { razorpaySubscriptionId: entity.id } });
  if (!row) {
    logger.warn(`Razorpay webhook for unknown add-on subscription ${entity.id}`);
    return null;
  }
  const status = STATUS_BY_EVENT[event.event];
  const paid = PAID_EVENTS.has(event.event);

  await tx.subscriptionAddon.update({
    where: { id: row.id },
    data: {
      ...(status && { status }),
      ...(entity.quantity && { quantity: entity.quantity }),
      ...(paid && { paidThrough: later(row.paidThrough, fromUnix(entity.current_end)) }),
    },
  });
  if (paid) {
    await recordInvoice(tx, row.organizationId, event.payload.payment?.entity, "Add-on", entity);
  }
  return row.organizationId;
}

// One-time message pack paid: grant the credits. The unique payment id on
// message_credits makes a duplicate grant impossible even without the
// event-id check.
async function handleOrderPaid(tx: ControlTx, event: RazorpayEvent) {
  const order = event.payload.order?.entity;
  const payment = event.payload.payment?.entity;
  const notes = notesOf(order);
  if (!order || !payment || notes.kind !== "credit" || !notes.organizationId || !notes.addonId) return null;

  const addon = await tx.addon.findUnique({ where: { id: notes.addonId } });
  if (!addon || addon.kind === "storage") return null;

  const quantity = Number(notes.quantity) || 1;
  const existing = await tx.messageCredit.findUnique({ where: { razorpayPaymentId: payment.id } });
  if (!existing) {
    await tx.messageCredit.create({
      data: {
        organizationId: notes.organizationId,
        channel: addon.kind,
        remaining: Number(addon.unitAmount) * quantity,
        expiresAt: new Date(Date.now() + (addon.validityDays ?? 365) * DAY_MS),
        razorpayPaymentId: payment.id,
      },
    });
  }
  await recordInvoice(tx, notes.organizationId, payment, `${addon.name} × ${quantity}`);
  return notes.organizationId;
}

// POST /webhooks/razorpay. Verifies the signature over the raw body,
// records the event id (a redelivery is a no-op) and applies it — all in
// one transaction, so a failure rolls back the event row too and Razorpay's
// retry gets a clean second attempt.
export async function handleRazorpayWebhook(rawBody: Buffer, signature: string | undefined, eventIdHeader?: string) {
  if (!razorpay.verifyWebhookSignature(rawBody, signature)) {
    throw new AppError("Invalid signature", 400);
  }

  const event = JSON.parse(rawBody.toString("utf8")) as RazorpayEvent;
  const eventId = eventIdHeader || createHash("sha256").update(rawBody).digest("hex");

  const organizationId = await controlDb.$transaction(async (tx) => {
    const seen = await tx.paymentWebhookEvent.findUnique({ where: { eventId } });
    if (seen) return null;
    await tx.paymentWebhookEvent.create({
      data: { eventId, event: event.event, payload: event as unknown as Prisma.InputJsonObject },
    });

    let orgId: string | null = null;
    const subscription = event.payload.subscription?.entity;
    if (event.event.startsWith("subscription.") && subscription) {
      orgId =
        notesOf(subscription).kind === "addon"
          ? await handleAddonSubscription(tx, event, subscription)
          : await handlePlanSubscription(tx, event, subscription);
    } else if (event.event === "order.paid") {
      orgId = await handleOrderPaid(tx, event);
    }

    if (orgId && (STATUS_BY_EVENT[event.event] || event.event === "order.paid")) {
      await platformAuditService.record(
        {
          action: `billing.${event.event}`,
          entityType: "subscription",
          targetOrganizationId: orgId,
          superAdminId: null,
          metadata: { razorpaySubscriptionId: subscription?.id, paymentId: event.payload.payment?.entity.id },
        },
        tx,
      );
    }
    return orgId;
  });

  if (organizationId) await entitlementService.invalidate(organizationId);
}
