// Predent's Flagsmith flags, evaluated per organization.
//
// The database stays the source of truth for what a plan includes
// (entitlement.service.ts). Flagsmith may only switch a feature off for some
// organizations (a kill switch) or open a beta feature that no plan sells. It
// never grants a paid feature.
//
// Optional settings (the app behaves as before without them):
//   FLAGSMITH_SERVER_KEY  server-side environment key
//   FLAGSMITH_API_URL     e.g. http://localhost:8787/api/v1/ (ChartSafe)
import "@/config/env"; // loads .env
import { logger } from "@/lib/logger";
import { createTenantFlags } from "@/lib/tenant-flags/kit";

export const BETA_FLAGS = {
  analyticsHighlights: "analytics_v2_beta",
} as const;

/** Turning `kill_<feature>` on in Flagsmith switches that plan feature off. */
export const killSwitchFor = (feature: string) => `kill_${feature}`;

export const tenantFlags = createTenantFlags({
  environmentKey: process.env.FLAGSMITH_SERVER_KEY,
  apiUrl: process.env.FLAGSMITH_API_URL,
  cacheSeconds: Number(process.env.FLAGSMITH_CACHE_SECONDS ?? 30),
  // The first request after a restart can take over two seconds.
  timeoutMs: 5000,
  // Only the organization ID and plan code are sent: never a user or patient.
  resolveTenant: (req) =>
    req.auth
      ? { id: req.auth.organizationId, traits: { plan: req.entitlements?.planCode ?? "free" } }
      : null,
  onError: (error) => logger.warn(`Flagsmith unavailable: ${error instanceof Error ? error.message : error}`),
});
