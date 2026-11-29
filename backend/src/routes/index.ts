import { Router } from "express";
import { userRouter } from "@/modules/user/user.routes";
import { authRouter } from "@/modules/auth/auth.routes";
import { platformAuthRouter } from "@/modules/platform-auth/platform-auth.routes";
import { adminRouter } from "@/modules/admin/admin.routes";
import { inviteRouter } from "@/modules/invites/invite.routes";
import { patientRouter } from "@/modules/patients/patient.routes";
import { appointmentRouter } from "@/modules/appointments/appointment.routes";
import { organizationRouter } from "@/modules/organization/organization.routes";
import { diagnosisCatalogRouter, encounterRouter, findingCatalogRouter } from "@/modules/clinical/clinical.routes";
import { dentalChartRouter } from "@/modules/dental-chart/dental-chart.routes";
import { procedureCatalogRouter, treatmentPlanRouter, planItemRouter } from "@/modules/treatment/treatment.routes";
import { billingRouter } from "@/modules/billing/billing.routes";
import { teethRouter } from "@/modules/teeth/teeth.routes";
import { labRouter, patientLabCaseRouter } from "@/modules/lab/lab.routes";
import { analyticsRouter, dashboardRouter } from "@/modules/analytics/analytics.routes";
import { pricingRouter, subscriptionRouter } from "@/modules/subscription/subscription.routes";
import { demoRouter } from "@/modules/demo/demo.routes";

export const router = Router();

router.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

router.use("/auth", authRouter);
router.use("/demo", demoRouter);
router.use("/users", userRouter);
router.use("/invites", inviteRouter);
router.use("/patients", patientRouter);
router.use("/appointments", appointmentRouter);
router.use("/organization", organizationRouter);
router.use("/teeth", teethRouter);
router.use("/findings", findingCatalogRouter);
router.use("/diagnoses", diagnosisCatalogRouter);
router.use("/encounters", encounterRouter);
router.use("/procedures", procedureCatalogRouter);
router.use("/treatment-plans", treatmentPlanRouter);
router.use("/treatment-plan-items", planItemRouter);
// dental-chart's own routes are relative to /patients/:patientId/dental-chart
router.use("/patients/:patientId/dental-chart", dentalChartRouter);
router.use("/patients/:patientId/lab-cases", patientLabCaseRouter);
router.use("/lab", labRouter);
router.use("/dashboard", dashboardRouter);
router.use("/analytics", analyticsRouter);
router.use("/subscription", subscriptionRouter);
router.use("/pricing", pricingRouter);
// billing's own routes are relative to /patients/:patientId
router.use("/patients/:patientId", billingRouter);
router.use("/admin/auth", platformAuthRouter);
router.use("/admin", adminRouter);
