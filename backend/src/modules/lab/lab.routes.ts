import { Router } from "express";
import { labController } from "@/modules/lab/lab.controller";
import { authenticate } from "@/middlewares/authenticate";
import { requireRole } from "@/middlewares/require-role";
import { validate } from "@/middlewares/validate";
import { DEFAULT_ADMIN_ROLE, DOCTOR_ROLE } from "@/modules/auth/roles.constants";
import {
  assignLabSchema,
  changeLabCaseStatusSchema,
  createLabCaseSchema,
  createLabItemSchema,
  createLabSchema,
  recordLabPaymentSchema,
  updateLabCaseSchema,
  updateLabItemSchema,
  updateLabSchema,
} from "@/modules/lab/lab.validation";

const adminOnly = requireRole(DEFAULT_ADMIN_ROLE);

// Mounted at /lab in routes/index.ts (a real prefix, never "/" — see the
// comment in clinical.routes.ts). Read access to cases is scoped per caller
// in lab.service.ts (a Doctor-only caller sees only their own cases);
// finer-grained write rules (case owner vs. Org Admin per status move) are
// enforced there too, since they depend on the case being changed.
export const labRouter = Router();
labRouter.use(authenticate);

// Catalog — anyone can read, only the Org Admin manages it.
labRouter.get("/items", labController.listItems);
labRouter.post("/items", adminOnly, validate(createLabItemSchema), labController.createItem);
labRouter.patch("/items/:id", adminOnly, validate(updateLabItemSchema), labController.updateItem);

labRouter.get("/labs", labController.listLabs);
labRouter.post("/labs", adminOnly, validate(createLabSchema), labController.createLab);
labRouter.patch("/labs/:id", adminOnly, validate(updateLabSchema), labController.updateLab);

labRouter.get("/form-schema", labController.getFormSchema);

// Cases
labRouter.post(
  "/cases",
  requireRole(DOCTOR_ROLE, DEFAULT_ADMIN_ROLE),
  validate(createLabCaseSchema),
  labController.createCase,
);
labRouter.get("/cases", labController.listCases);
labRouter.get("/cases/defaults", labController.getDefaults);
labRouter.get("/cases/:id", labController.getCase);
labRouter.patch("/cases/:id", validate(updateLabCaseSchema), labController.updateCase);
labRouter.post("/cases/:id/status", validate(changeLabCaseStatusSchema), labController.changeStatus);
labRouter.post("/cases/:id/assign", adminOnly, validate(assignLabSchema), labController.assignLab);
labRouter.post(
  "/cases/:id/lab-payments",
  adminOnly,
  validate(recordLabPaymentSchema),
  labController.recordLabPayment,
);
labRouter.get("/cases/:id/lab-payments", adminOnly, labController.listLabPayments);

// Mounted at /patients/:patientId/lab-cases — the patient page's lab tab.
export const patientLabCaseRouter = Router({ mergeParams: true });
patientLabCaseRouter.use(authenticate);
patientLabCaseRouter.get("/", labController.listCases);
