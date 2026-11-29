import type { Entitlements } from "@/modules/subscription/entitlement.service";

export {};

declare global {
  namespace Express {
    interface Request {
      auth?: {
        userId: string;
        organizationId: string;
        roles: string[];
      };
      // Set by authenticate — the org's plan, limits and access state.
      entitlements?: Entitlements;
      platformAuth?: {
        superAdminId: string;
      };
    }
  }
}
