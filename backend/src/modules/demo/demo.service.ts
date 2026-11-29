// Instant demo clinics, and the A/B test of their first screen: an empty clinic
// against one with a sample day (Flagsmith flag demo_first_screen).
import { logger } from "@/lib/logger";
import { AppError } from "@/middlewares/error-handler";
import { tenantFlags } from "@/lib/tenant-flags";
import { experiments } from "@/lib/tenant-flags/experiments";
import { authService } from "@/modules/auth/auth.service";
import { demoOrganizationService } from "@/modules/auth/demo-organization.service";
import { seedSampleDay } from "@/modules/demo/sample-day";

const KILL_SWITCH_FLAG = "demo_signups_enabled";
const EXPERIMENT_FLAG = "demo_first_screen";
const SAMPLE_VARIANT = "sample_day";
export const DEMO_LIFETIME_MS = 24 * 60 * 60 * 1000;
const MAX_LIVE_DEMOS = 500;
const FALLBACK_TIMEZONE = "Asia/Kolkata";

export const DEMO_UNAVAILABLE_CODE = "DEMO_UNAVAILABLE";

async function start(meta: { userAgent?: string; ip?: string }) {
  // Closed unless Flagsmith says otherwise: an open endpoint that creates
  // organizations must not be on by accident or during an outage.
  const flags = await tenantFlags.forTenant({ id: "demo-signups" });
  if (!flags.enabled(KILL_SWITCH_FLAG, false)) {
    throw new AppError("Instant demos are switched off right now.", 403, { code: DEMO_UNAVAILABLE_CODE });
  }
  if ((await demoOrganizationService.count()) >= MAX_LIVE_DEMOS) {
    throw new AppError("All demo clinics are in use. Please try again later.", 503);
  }

  const { organization, user, userId } = await demoOrganizationService.create();

  // Records the exposure: the visitor is about to see this first screen.
  const variant = await experiments.assignVariant(EXPERIMENT_FLAG, organization.id, {
    plan: "free",
    isDemo: true,
  });
  if (variant === SAMPLE_VARIANT) {
    try {
      await seedSampleDay(organization.id, userId, organization.timezone ?? FALLBACK_TIMEZONE);
    } catch (error) {
      // The visitor still gets a demo; the experiment's guardrail counts this.
      experiments.track("demo_error", organization.id);
      logger.error(`Demo sample day failed for ${organization.id}: ${(error as Error).message}`);
    }
  }

  const tokens = await authService.issueTokens(organization.id, userId, meta);
  return {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresAt: tokens.expiresAt,
    user: { ...user, organizationId: organization.id },
    expiresInHours: DEMO_LIFETIME_MS / 3_600_000,
  };
}

/** Deletes demos older than a day. One failure doesn't stop the rest. */
async function purgeExpired(now: Date = new Date()): Promise<number> {
  const ids = await demoOrganizationService.listCreatedBefore(new Date(now.getTime() - DEMO_LIFETIME_MS));
  let purged = 0;
  for (const id of ids) {
    try {
      await demoOrganizationService.remove(id);
      purged += 1;
    } catch (error) {
      logger.error(`Demo purge failed for ${id}: ${(error as Error).message}`);
    }
  }
  if (purged) logger.info(`Purged ${purged} expired demo organizations`);
  return purged;
}

export const demoService = { start, purgeExpired };
