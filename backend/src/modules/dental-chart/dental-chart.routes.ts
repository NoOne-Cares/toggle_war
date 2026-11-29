import { Router } from "express";
import { dentalChartController } from "@/modules/dental-chart/dental-chart.controller";
import { authenticate } from "@/middlewares/authenticate";
import { validate } from "@/middlewares/validate";
import { createChartEntrySchema } from "@/modules/dental-chart/dental-chart.validation";

export const dentalChartRouter = Router();

dentalChartRouter.use(authenticate);

// Mounted under /patients/:patientId/dental-chart — see routes/index.ts.
dentalChartRouter.get("/", dentalChartController.getChart);
dentalChartRouter.post("/", validate(createChartEntrySchema), dentalChartController.addEntry);
dentalChartRouter.get("/history/:tooth", dentalChartController.getToothHistory);
