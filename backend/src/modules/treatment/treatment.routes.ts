import { Router } from "express";
import { treatmentController } from "@/modules/treatment/treatment.controller";
import { authenticate } from "@/middlewares/authenticate";
import { validate } from "@/middlewares/validate";
import {
  bookPhaseAppointmentSchema,
  createPlanItemSchema,
  createProcedureCatalogSchema,
  createTreatmentPlanSchema,
  updatePlanItemSchema,
  updateTreatmentImageSchema,
  updateTreatmentPlanSchema,
  uploadTreatmentImagesSchema,
} from "@/modules/treatment/treatment.validation";
import { uploadClinicalImages } from "@/middlewares/upload";

// Three routers, each mounted at its own real prefix in routes/index.ts —
// NOT mounted at "/" (see the comment in clinical.routes.ts for why that's
// unsafe: it makes `authenticate` intercept every request in the API,
// turning unknown paths into 401s instead of 404s).

export const procedureCatalogRouter = Router();
procedureCatalogRouter.use(authenticate);
procedureCatalogRouter.get("/catalog", treatmentController.listProcedureCatalog);
procedureCatalogRouter.post(
  "/catalog",
  validate(createProcedureCatalogSchema),
  treatmentController.createProcedureCatalogEntry,
);

export const treatmentPlanRouter = Router();
treatmentPlanRouter.use(authenticate);
treatmentPlanRouter.post("/", validate(createTreatmentPlanSchema), treatmentController.createPlan);
treatmentPlanRouter.get("/", treatmentController.listPlans);
treatmentPlanRouter.get("/:id", treatmentController.getPlanById);
treatmentPlanRouter.patch("/:id", validate(updateTreatmentPlanSchema), treatmentController.updatePlan);
treatmentPlanRouter.post("/:id/items", validate(createPlanItemSchema), treatmentController.addPlanItem);
treatmentPlanRouter.post(
  "/:id/phases/:phase/appointment",
  validate(bookPhaseAppointmentSchema),
  treatmentController.bookPhaseAppointment,
);

treatmentPlanRouter.get("/:id/images", treatmentController.listPlanImages);

export const planItemRouter = Router();
planItemRouter.use(authenticate);
planItemRouter.patch("/:itemId", validate(updatePlanItemSchema), treatmentController.updatePlanItem);

// X-rays / patient photos — multipart/form-data, files in the `images` field
// (up to 10 per request). The metadata fields apply to every file sent.
planItemRouter.post(
  "/:itemId/images",
  uploadClinicalImages("images"),
  validate(uploadTreatmentImagesSchema),
  treatmentController.uploadItemImages,
);
planItemRouter.get("/:itemId/images", treatmentController.listItemImages);
planItemRouter.patch(
  "/:itemId/images/:imageId",
  validate(updateTreatmentImageSchema),
  treatmentController.updateItemImage,
);
planItemRouter.delete("/:itemId/images/:imageId", treatmentController.deleteItemImage);
