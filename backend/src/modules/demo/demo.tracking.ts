// The demo experiment's metric. Separate from demo.service.ts so other modules'
// controllers can call it without an import cycle.
import { logger } from "@/lib/logger";
import { experiments } from "@/lib/tenant-flags/experiments";
import { demoOrganizationService } from "@/modules/auth/demo-organization.service";

/**
 * Notes that a demo visitor did something real (opened or added a patient, or
 * booked). Real organizations are never tracked. Never delays or fails the
 * request that calls it.
 */
export function recordDemoAction(organizationId: string): void {
  demoOrganizationService
    .isDemo(organizationId)
    .then((demo) => {
      if (demo) experiments.track("first_action", organizationId);
    })
    .catch((error: Error) => logger.warn(`Demo action not recorded: ${error.message}`));
}
