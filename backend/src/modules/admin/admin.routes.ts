import { Router } from "express";
import { adminController } from "@/modules/admin/admin.controller";
import { authenticatePlatform } from "@/middlewares/authenticate-platform";
import { validate } from "@/middlewares/validate";
import {
  assignPlanSchema,
  extendTrialSchema,
  setPricingRegionSchema,
  updateOrganizationStatusSchema,
} from "@/modules/admin/admin.validation";

export const adminRouter = Router();

adminRouter.use(authenticatePlatform);

adminRouter.get("/organizations", adminController.listOrganizations);
adminRouter.get("/organizations/:id", adminController.getOrganization);
adminRouter.patch(
  "/organizations/:id/status",
  validate(updateOrganizationStatusSchema),
  adminController.updateOrganizationStatus,
);
adminRouter.delete("/organizations/:id", adminController.deleteOrganization);
adminRouter.get("/organizations/:id/users", adminController.listOrganizationUsers);
adminRouter.get("/plans", adminController.listPlans);
adminRouter.patch("/organizations/:id/plan", validate(assignPlanSchema), adminController.assignPlan);
adminRouter.post("/organizations/:id/extend-trial", validate(extendTrialSchema), adminController.extendTrial);
adminRouter.patch("/organizations/:id/region", validate(setPricingRegionSchema), adminController.setPricingRegion);
