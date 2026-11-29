import { Router } from "express";
import { organizationController } from "@/modules/organization/organization.controller";
import { authenticate } from "@/middlewares/authenticate";
import { requireRole } from "@/middlewares/require-role";
import { validate } from "@/middlewares/validate";
import { DEFAULT_ADMIN_ROLE } from "@/modules/auth/roles.constants";
import { updateOrganizationSchema } from "@/modules/organization/organization.validation";

export const organizationRouter = Router();

organizationRouter.use(authenticate);

organizationRouter.get("/", organizationController.getMine);
organizationRouter.patch(
  "/",
  requireRole(DEFAULT_ADMIN_ROLE),
  validate(updateOrganizationSchema),
  organizationController.updateDetails,
);
