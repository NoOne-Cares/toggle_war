import { z } from "zod";
import { toothCodeSchema } from "@/lib/tooth";

const TOOTH_SURFACES = ["mesial", "distal", "occlusal", "buccal", "lingual", "incisal", "whole"] as const;

export const BLOOD_SUGAR_TYPES = ["fasting", "random", "post_prandial"] as const;

// Every vital is optional; ranges only reject obvious typos. Nullable so an
// update can clear a reading. Units: mmHg, beats/min, breaths/min, °F, mg/dL.
const vitalsFields = {
  bpSystolic: z.number().int().min(50).max(300).nullable().optional(),
  bpDiastolic: z.number().int().min(20).max(200).nullable().optional(),
  pulseRate: z.number().int().min(20).max(250).nullable().optional(),
  respiratoryRate: z.number().int().min(4).max(80).nullable().optional(),
  temperature: z.number().min(77).max(113).nullable().optional(),
  bloodSugar: z.number().min(10).max(1500).nullable().optional(),
  bloodSugarType: z.enum(BLOOD_SUGAR_TYPES).nullable().optional(),
};

type VitalsInput = { [K in keyof typeof vitalsFields]?: z.infer<(typeof vitalsFields)[K]> };

// Mirrors the CHECK constraints in the add_encounter_vitals migration. BP is
// always sent as a pair. On update, the sugar-type rule is checked against
// the stored reading in clinical.service.ts instead.
function presence(value: unknown): "absent" | "cleared" | "set" {
  if (value === undefined) return "absent";
  return value === null ? "cleared" : "set";
}

function refineVitals(data: VitalsInput, ctx: z.RefinementCtx) {
  if (presence(data.bpSystolic) !== presence(data.bpDiastolic)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["bpDiastolic"], message: "bpSystolic and bpDiastolic must be given together" });
  } else if (typeof data.bpSystolic === "number" && typeof data.bpDiastolic === "number" && data.bpSystolic <= data.bpDiastolic) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["bpDiastolic"], message: "bpDiastolic must be lower than bpSystolic" });
  }
}

function refineSugarOnCreate(data: VitalsInput, ctx: z.RefinementCtx) {
  if (data.bloodSugarType != null && data.bloodSugar == null) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["bloodSugarType"], message: "bloodSugarType requires bloodSugar" });
  }
}

// appointmentId is optional — an encounter can be started ad hoc (e.g. a
// walk-in never formally booked) or tied to an existing appointment, in
// which case starting it also transitions that appointment to
// in_consultation through AppointmentService (see clinical.service.ts).
export const startEncounterSchema = z
  .object({
    patientId: z.string().uuid(),
    doctorId: z.string().uuid(),
    appointmentId: z.string().uuid().optional(),
    chiefComplaint: z.string().optional(),
    notes: z.string().optional(),
    ...vitalsFields,
  })
  .superRefine(refineVitals)
  .superRefine(refineSugarOnCreate);

export const updateEncounterSchema = z
  .object({
    chiefComplaint: z.string().optional(),
    notes: z.string().optional(),
    ...vitalsFields,
  })
  .superRefine(refineVitals)
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: "At least one field must be provided",
  });

export const listEncountersQuerySchema = z.object({
  patientId: z.string().uuid().optional(),
  doctorId: z.string().uuid().optional(),
  status: z.enum(["in_progress", "completed", "cancelled"]).optional(),
});

// `finding` is always required free text — a doctor can always just type
// one, whether or not it's in the catalog. `findingId` is an optional
// catalog pick (validated against the catalog if given); when it's omitted
// and saveToCatalog is true, the typed `finding` text is instead promoted
// into a reusable org catalog entry (optionally filed under categoryName,
// default "Custom") for next time.
export const recordFindingSchema = z.object({
  toothNumber: toothCodeSchema,
  surfaces: z.array(z.enum(TOOTH_SURFACES)).min(1).optional(),
  findingId: z.string().uuid().optional(),
  finding: z.string().min(1),
  saveToCatalog: z.boolean().optional(),
  categoryName: z.string().optional(),
});

export const createFindingCatalogSchema = z.object({
  categoryName: z.string().min(1),
  name: z.string().min(1),
});

// Exactly one of diagnosisId (catalog pick) or customDiagnosis (free text)
// is required — mirrors the CHECK constraint in the migration. When
// customDiagnosis is used, saveToCatalog: true also promotes it into a
// reusable org catalog entry (optionally filed under categoryName, default
// "Custom") instead of staying a one-off value.
export const recordDiagnosisSchema = z
  .object({
    findingId: z.string().uuid().optional(),
    toothNumber: toothCodeSchema,
    surfaces: z.array(z.enum(TOOTH_SURFACES)).min(1).optional(),
    diagnosisId: z.string().uuid().optional(),
    customDiagnosis: z.string().min(1).optional(),
    saveToCatalog: z.boolean().optional(),
    categoryName: z.string().optional(),
    notes: z.string().optional(),
  })
  .refine((data) => Boolean(data.diagnosisId) !== Boolean(data.customDiagnosis), {
    message: "Provide exactly one of diagnosisId or customDiagnosis",
    path: ["diagnosisId"],
  });

export const createDiagnosisCatalogSchema = z.object({
  categoryName: z.string().min(1),
  name: z.string().min(1),
  code: z.string().optional(),
});
