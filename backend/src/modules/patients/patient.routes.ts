import { Router } from "express";
import { patientController } from "@/modules/patients/patient.controller";
import { authenticate } from "@/middlewares/authenticate";
import { requireRole } from "@/middlewares/require-role";
import { validate } from "@/middlewares/validate";
import { createPatientSchema, updatePatientSchema } from "@/modules/patients/patient.validation";
import { DEFAULT_ADMIN_ROLE } from "@/modules/auth/roles.constants";

export const patientRouter = Router();

patientRouter.use(authenticate);

// Any authenticated tenant member (receptionist/admin/doctor/staff) can
// register or look up a patient. GET / is scoped by organizationId for
// everyone, plus narrowed to "patients this doctor has an appointment with"
// for a caller who holds the Doctor role and not also Org Admin — see
// restrictedDoctorId in patient.service.ts (CLAUDE.md rule #4).
patientRouter.post("/", validate(createPatientSchema), patientController.create);
patientRouter.get("/", patientController.list);
patientRouter.get("/by-doctor/:doctorId", requireRole(DEFAULT_ADMIN_ROLE), patientController.listByDoctor);
patientRouter.get("/:id", patientController.getById);
patientRouter.patch("/:id", validate(updatePatientSchema), patientController.update);
