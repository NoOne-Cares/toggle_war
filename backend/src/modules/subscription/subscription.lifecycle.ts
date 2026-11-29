import { controlDb } from "@/lib/control-prisma";
import { logger } from "@/lib/logger";
import { razorpay } from "@/lib/razorpay";
import { env } from "@/config/env";
import { emailQueue } from "@/queues/jobs/email.job";
import { platformAuditService } from "@/modules/audit/platform-audit.service";
import { userService } from "@/modules/user/user.service";
import { Entitlements, entitlementService } from "@/modules/subscription/entitlement.service";
import { DAY_MS, GRACE_DAYS, LOCK_AFTER_DAYS } from "@/modules/subscription/subscription.constants";

// Days on which reminders go out. The sweep runs once a day, so each
// whole-day value is hit exactly once.
const TRIAL_REMINDER_DAYS_LEFT = new Set([7, 3, 1]);
const OVERDUE_REMINDER_DAYS = new Set([1, GRACE_DAYS, 20, LOCK_AFTER_DAYS - 3]);

const formatDate = (date: Date | null) => date?.toISOString().slice(0, 10) ?? "";

function reminderFor(organizationName: string, e: Entitlements, now: Date): { subject: string; body: string } | null {
  const renewUrl = `${env.appUrl}/settings/subscription`;

  if (e.isTrial && e.trialEndsAt) {
    const daysLeft = Math.ceil((e.trialEndsAt.getTime() - now.getTime()) / DAY_MS);
    if (!TRIAL_REMINDER_DAYS_LEFT.has(daysLeft)) return null;
    return {
      subject: `Your free trial ends in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`,
      body:
        `The free trial for ${organizationName} ends on ${formatDate(e.trialEndsAt)}. ` +
        `After that the account is locked, and all its data is permanently deleted on ${formatDate(e.purgeAt)}. ` +
        `Choose a plan to keep your data: ${renewUrl}`,
    };
  }

  if (e.paidThrough && e.accessState !== "full") {
    const daysOverdue = Math.floor((now.getTime() - e.paidThrough.getTime()) / DAY_MS);
    if (!OVERDUE_REMINDER_DAYS.has(daysOverdue)) return null;
    return {
      subject: `Payment overdue for ${organizationName}`,
      body:
        `We couldn't collect your subscription payment, due ${formatDate(e.paidThrough)}. ` +
        `The account becomes read-only on ${formatDate(e.readOnlyAt)}, is locked on ${formatDate(e.lockedAt)}, ` +
        `and all its data is permanently deleted on ${formatDate(e.purgeAt)}. ` +
        `Export anything you need, or pay now to keep everything: ${renewUrl}`,
    };
  }
  return null;
}

async function notifyAdmins(organizationId: string, message: { subject: string; body: string }) {
  const emails = await userService.findAdminEmails(organizationId);
  await Promise.all(emails.map((to) => emailQueue.add("subscription-reminder", { to, ...message })));
}

// When an org locks: stop any Razorpay subscriptions still retrying, so
// nobody is charged for an account that's about to be wiped.
async function cancelOpenRazorpaySubscriptions(organizationId: string) {
  const [subscription, addons] = await Promise.all([
    controlDb.subscription.findUnique({ where: { organizationId } }),
    controlDb.subscriptionAddon.findMany({ where: { organizationId, status: { not: "cancelled" } } }),
  ]);
  const ids = [
    subscription?.status !== "cancelled" ? subscription?.razorpaySubscriptionId : null,
    ...addons.map((a) => a.razorpaySubscriptionId),
  ].filter((id): id is string => Boolean(id));

  for (const id of ids) {
    await razorpay
      .cancelSubscription(id, false)
      .catch((err) => logger.warn(`Failed to cancel Razorpay subscription ${id}: ${err.message}`));
  }
}

// Daily sweep (see subscription-lifecycle.job.ts). Access itself never
// waits on this — entitlement.service.ts derives it from timestamps on
// every request. This only does the side effects: reminder emails, and
// scheduling (or un-scheduling) the data wipe.
export async function runSubscriptionLifecycle(now: Date = new Date()) {
  const organizations = await controlDb.organization.findMany({
    where: { deletedAt: null, dataPurgedAt: null, status: { not: "cancelled" } },
    select: { id: true, name: true, purgeAfter: true },
  });

  let scheduled = 0;
  for (const organization of organizations) {
    try {
      const e = await entitlementService.getFresh(organization.id, now);

      if (e.accessState === "locked" && !organization.purgeAfter && e.purgeAt) {
        await controlDb.$transaction(async (tx) => {
          await tx.organization.update({ where: { id: organization.id }, data: { purgeAfter: e.purgeAt } });
          await platformAuditService.record(
            {
              action: e.isTrial ? "subscription.trial_expired" : "subscription.locked",
              entityType: "organization",
              entityId: organization.id,
              targetOrganizationId: organization.id,
              superAdminId: null,
              metadata: { lockedAt: e.lockedAt, purgeAfter: e.purgeAt },
            },
            tx,
          );
        });
        await cancelOpenRazorpaySubscriptions(organization.id);
        await notifyAdmins(organization.id, {
          subject: `${organization.name}: account locked`,
          body:
            `Your account is locked and all its data will be permanently deleted on ${formatDate(e.purgeAt)}. ` +
            `Choose a plan before then to restore access: ${env.appUrl}/settings/subscription`,
        });
        scheduled++;
        continue;
      }

      // Paid, or trial extended, since the wipe was scheduled.
      if (e.accessState !== "locked" && organization.purgeAfter) {
        await controlDb.organization.update({ where: { id: organization.id }, data: { purgeAfter: null } });
      }

      const reminder = reminderFor(organization.name, e, now);
      if (reminder) await notifyAdmins(organization.id, reminder);
    } catch (err) {
      logger.error(`Subscription lifecycle failed for org ${organization.id}: ${(err as Error).message}`);
    }
  }

  logger.info(`Subscription lifecycle sweep: ${organizations.length} org(s) checked, ${scheduled} newly locked`);
}
