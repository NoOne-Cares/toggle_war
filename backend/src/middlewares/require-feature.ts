import { NextFunction, Request, Response } from "express";
import { AppError } from "@/middlewares/error-handler";
import { entitlementService } from "@/modules/subscription/entitlement.service";
import { FeatureKey, SUBSCRIPTION_ERRORS } from "@/modules/subscription/subscription.constants";
import { killSwitchFor, tenantFlags } from "@/lib/tenant-flags";

// Gates a route on a plan feature (plans.features). Must come after
// authenticate, which loads req.entitlements. The plan decides who has the
// feature; the Flagsmith kill switch can only take it away.
export function requireFeature(feature: FeatureKey) {
  const switchedOff = tenantFlags.killSwitch(killSwitchFor(feature));
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.entitlements || !entitlementService.hasFeature(req.entitlements, feature)) {
      next(
        new AppError("This feature isn't included in your plan. Upgrade to Pro+ to use it.", 403, {
          code: SUBSCRIPTION_ERRORS.featureNotInPlan,
          feature,
        }),
      );
      return;
    }
    switchedOff(req, res, next);
  };
}
