import { Router } from "express";
import { analyticsController } from "@/modules/analytics/analytics.controller";
import { authenticate } from "@/middlewares/authenticate";
import { requireRole } from "@/middlewares/require-role";
import { requireFeature } from "@/middlewares/require-feature";
import { BETA_FLAGS, tenantFlags } from "@/lib/tenant-flags";
import { FEATURES } from "@/modules/subscription/subscription.constants";
import { validateQuery } from "@/middlewares/validate-query";
import { CLINIC_ADMIN_ROLE, DEFAULT_ADMIN_ROLE, DOCTOR_ROLE } from "@/modules/auth/roles.constants";
import { analyticsQuerySchema } from "@/modules/analytics/analytics.validation";

const adminOnly = requireRole(DEFAULT_ADMIN_ROLE, CLINIC_ADMIN_ROLE);

// Mounted at /dashboard (a real prefix, never "/" — see clinical.routes.ts).
export const dashboardRouter = Router();
dashboardRouter.use(authenticate);
dashboardRouter.get("/overview", adminOnly, analyticsController.overview);
// A doctor's own day, pinned to the caller: no clinic-wide money, and no lab
// cost, vendor or margin — only the lab cases the doctor ordered.
dashboardRouter.get("/my-overview", requireRole(DOCTOR_ROLE), analyticsController.myOverview);
// The 30-day trend card on the admin overview. Same handlers as the Pro+
// /analytics reports below, but not feature-gated: the overview is in every plan.
dashboardRouter.get("/summary", adminOnly, validateQuery(analyticsQuerySchema), analyticsController.summary);
dashboardRouter.get("/revenue", adminOnly, validateQuery(analyticsQuerySchema), analyticsController.revenue);

// Mounted at /analytics — a Pro+ feature (the dashboards above are in every
// plan). Money reports are admin-only here; the rest are scoped per caller in
// analytics.service.ts (a Doctor-only caller sees only their own numbers,
// Receptionist/Staff get 403).
export const analyticsRouter = Router();
analyticsRouter.use(authenticate, requireFeature(FEATURES.analytics));
analyticsRouter.get("/receivables", adminOnly, analyticsController.receivables);
analyticsRouter.use(validateQuery(analyticsQuerySchema));
analyticsRouter.get("/summary", analyticsController.summary);
// Beta: opened per organization in Flagsmith. Closed if Flagsmith is unreachable.
analyticsRouter.get(
  "/highlights",
  tenantFlags.requireFlag(BETA_FLAGS.analyticsHighlights),
  analyticsController.highlights,
);
analyticsRouter.get("/revenue", adminOnly, analyticsController.revenue);
analyticsRouter.get("/appointments", analyticsController.appointments);
analyticsRouter.get("/patients", analyticsController.patients);
analyticsRouter.get("/treatments", analyticsController.treatments);
analyticsRouter.get("/doctors", analyticsController.doctors);
analyticsRouter.get("/lab", analyticsController.lab);
