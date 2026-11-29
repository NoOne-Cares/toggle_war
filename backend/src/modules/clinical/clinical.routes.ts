import { Router } from "express";
import { clinicalController } from "@/modules/clinical/clinical.controller";
import { authenticate } from "@/middlewares/authenticate";
import { validate } from "@/middlewares/validate";
import {
  createDiagnosisCatalogSchema,
  createFindingCatalogSchema,
  recordDiagnosisSchema,
  recordFindingSchema,
  startEncounterSchema,
  updateEncounterSchema,
} from "@/modules/clinical/clinical.validation";

// Three routers, each mounted at its own real prefix in routes/index.ts
// ("/findings", "/diagnoses", "/encounters") — NOT mounted at "/", which
// would make `authenticate` below intercept every request in the API
// regardless of whether any route actually matched (Express runs `.use()`
// middleware on prefix match alone, before route matching — mounting at
// "/" turned every unknown path into a 401 instead of a 404).

export const findingCatalogRouter = Router();
findingCatalogRouter.use(authenticate);
findingCatalogRouter.get("/catalog", clinicalController.listFindingCatalog);
findingCatalogRouter.post(
  "/catalog",
  validate(createFindingCatalogSchema),
  clinicalController.createFindingCatalogEntry,
);

export const diagnosisCatalogRouter = Router();
diagnosisCatalogRouter.use(authenticate);
diagnosisCatalogRouter.get("/catalog", clinicalController.listDiagnosisCatalog);
diagnosisCatalogRouter.post(
  "/catalog",
  validate(createDiagnosisCatalogSchema),
  clinicalController.createDiagnosisCatalogEntry,
);

export const encounterRouter = Router();
encounterRouter.use(authenticate);

encounterRouter.post("/", validate(startEncounterSchema), clinicalController.startEncounter);
encounterRouter.get("/", clinicalController.list);
encounterRouter.get("/:id", clinicalController.getById);
encounterRouter.patch("/:id", validate(updateEncounterSchema), clinicalController.update);
encounterRouter.patch("/:id/complete", clinicalController.complete);
encounterRouter.patch("/:id/cancel", clinicalController.cancel);

encounterRouter.post("/:id/findings", validate(recordFindingSchema), clinicalController.recordFinding);
encounterRouter.get("/:id/findings", clinicalController.listFindings);

encounterRouter.post("/:id/diagnoses", validate(recordDiagnosisSchema), clinicalController.recordDiagnosis);
encounterRouter.get("/:id/diagnoses", clinicalController.listDiagnoses);
