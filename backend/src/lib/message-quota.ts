import { controlDb } from "@/lib/control-prisma";
import { AppError } from "@/middlewares/error-handler";
import { entitlementService } from "@/modules/subscription/entitlement.service";
import { SUBSCRIPTION_ERRORS } from "@/modules/subscription/subscription.constants";

export type MessageChannel = "whatsapp" | "sms";

// Usage is metered per calendar month in UTC.
function periodStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

// Reserves `count` messages for an outgoing patient message: the plan's
// monthly allowance first, then prepaid pack credits (soonest-expiring
// first). Throws 402 MESSAGE_QUOTA_EXCEEDED when neither covers it.
//
// Meant to be called by the communication worker that relays outbox
// events — never inline in a request handler (CLAUDE.md rule #8). A locked
// or suspended org sends nothing.
export async function consumeMessageQuota(
  organizationId: string,
  channel: MessageChannel,
  count = 1,
  now: Date = new Date(),
): Promise<{ source: "allowance" | "credit" }> {
  const entitlements = await entitlementService.get(organizationId, now);
  if (entitlements.accessState === "locked" || entitlements.accessState === "suspended") {
    throw new AppError("This organization's subscription is not active", 402, { code: SUBSCRIPTION_ERRORS.locked });
  }

  const allowance = channel === "whatsapp" ? entitlements.limits.whatsappPerMonth : entitlements.limits.smsPerMonth;

  if (count <= allowance) {
    // Single atomic statement: the increment only happens if it stays within
    // the allowance, so concurrent senders can't overshoot it.
    const affected = await controlDb.$executeRaw`
      INSERT INTO "usage_counters" ("organization_id", "metric", "period_start", "used")
      VALUES (${organizationId}::uuid, ${channel}, ${periodStart(now)}::date, ${count})
      ON CONFLICT ("organization_id", "metric", "period_start")
      DO UPDATE SET "used" = "usage_counters"."used" + ${count}
      WHERE "usage_counters"."used" + ${count} <= ${allowance}`;
    if (affected > 0) return { source: "allowance" };
  }

  const credited = await controlDb.$executeRaw`
    UPDATE "message_credits" SET "remaining" = "remaining" - ${count}
    WHERE "id" = (
      SELECT "id" FROM "message_credits"
      WHERE "organization_id" = ${organizationId}::uuid
        AND "channel" = ${channel}::"addon_kind"
        AND "expires_at" > ${now}
        AND "remaining" >= ${count}
      ORDER BY "expires_at" ASC
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )`;
  if (credited > 0) return { source: "credit" };

  throw new AppError(`Monthly ${channel === "whatsapp" ? "WhatsApp" : "SMS"} message quota used up`, 402, {
    code: SUBSCRIPTION_ERRORS.messageQuotaExceeded,
    channel,
  });
}

// This month's usage and remaining credits, for the subscription overview.
export async function getMessageUsage(organizationId: string, now: Date = new Date()) {
  const [entitlements, counters, credits] = await Promise.all([
    entitlementService.get(organizationId, now),
    controlDb.usageCounter.findMany({ where: { organizationId, periodStart: periodStart(now) } }),
    controlDb.messageCredit.groupBy({
      by: ["channel"],
      where: { organizationId, expiresAt: { gt: now }, remaining: { gt: 0 } },
      _sum: { remaining: true },
    }),
  ]);

  const used = (metric: MessageChannel) => counters.find((c) => c.metric === metric)?.used ?? 0;
  const credit = (channel: MessageChannel) => credits.find((c) => c.channel === channel)?._sum.remaining ?? 0;

  return {
    periodStart: periodStart(now),
    whatsapp: { used: used("whatsapp"), allowance: entitlements.limits.whatsappPerMonth, credits: credit("whatsapp") },
    sms: { used: used("sms"), allowance: entitlements.limits.smsPerMonth, credits: credit("sms") },
  };
}
