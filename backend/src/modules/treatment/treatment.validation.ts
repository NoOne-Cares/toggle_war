import { z } from "zod";
import {
  ARCH_REGIONS,
  QUADRANT_REGIONS,
  archRegionOf,
  quadrantRegionOf,
  toothCodeSchema,
  type ArchRegion,
  type QuadrantRegion,
} from "@/lib/tooth";
import { APPOINTMENT_TYPES } from "@/modules/appointments/appointment.validation";

const TOOTH_SURFACES = ["mesial", "distal", "occlusal", "buccal", "lingual", "incisal", "whole"] as const;
const money = z.coerce.number().nonnegative();
const HH_MM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

// What a procedure's defaultPrice is the price FOR: one tooth, one quadrant,
// one arch or the whole mouth. Drives the suggested price of a plan item.
export const PRICING_UNITS = ["tooth", "quadrant", "arch", "mouth"] as const;
// What a plan item covers. One item = one price, whatever it covers.
export const ITEM_SCOPES = ["tooth", "teeth", "quadrant", "arch", "mouth"] as const;

export const createProcedureCatalogSchema = z.object({
  categoryName: z.string().min(1),
  name: z.string().min(1),
  code: z.string().optional(),
  requiresTooth: z.boolean().optional(),
  requiresSurface: z.boolean().optional(),
  defaultPrice: money.optional(),
  pricingUnit: z.enum(PRICING_UNITS).optional(),
});

export const createTreatmentPlanSchema = z.object({
  patientId: z.string().uuid(),
  estimatedVisits: z.number().int().positive().optional(),
  notes: z.string().optional(),
});

export const updateTreatmentPlanSchema = z
  .object({
    status: z.enum(["proposed", "active", "completed", "cancelled"]).optional(),
    estimatedVisits: z.number().int().positive().optional(),
    notes: z.string().optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: "At least one field must be provided",
  });

// Exactly one of procedureId (catalog pick) or customProcedureLabel is
// required — mirrors the CHECK constraint in the migration. agreedPrice is
// optional: when omitted it defaults to the procedure's own default price
// (service layer) — required explicitly when there's no default to fall
// back on (a custom label, or a catalog procedure with no price set yet).
// When customProcedureLabel is used, saveToCatalog: true also promotes it
// into a reusable org catalog entry (optionally filed under categoryName,
// default "Custom") instead of staying a one-off value.
//
// scope decides what one item (one price) covers:
//   tooth    — toothNumber (the default; today's behaviour)
//   teeth    — a hand-picked group, e.g. a bridge on 14-16: `teeth`, 2+
//   quadrant — `region` UR|UL|LL|LR and the `teeth` in it
//   arch     — `region` upper|lower and the `teeth` in it
//   mouth    — the `teeth` worked on
// Only a tooth-scope item has a toothNumber or surfaces. Mirrors the CHECK
// constraints in the add_item_scope migration.
export const createPlanItemSchema = z
  .object({
    encounterId: z.string().uuid().optional(),
    diagnosisId: z.string().uuid().optional(),
    scope: z.enum(ITEM_SCOPES).default("tooth"),
    toothNumber: toothCodeSchema.optional(),
    region: z.string().optional(),
    teeth: z.array(toothCodeSchema).optional(),
    surfaces: z.array(z.enum(TOOTH_SURFACES)).optional(),
    procedureId: z.string().uuid().optional(),
    customProcedureLabel: z.string().min(1).optional(),
    saveToCatalog: z.boolean().optional(),
    categoryName: z.string().optional(),
    agreedPrice: money.optional(),
    priceOverrideReason: z.string().optional(),
    priority: z.number().int().optional(),
    phase: z.number().int().positive().optional(),
    notes: z.string().optional(),
  })
  .refine((data) => Boolean(data.procedureId) !== Boolean(data.customProcedureLabel), {
    message: "Provide exactly one of procedureId or customProcedureLabel",
    path: ["procedureId"],
  })
  .superRefine((data, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    const teeth = [...new Set(data.teeth ?? [])];

    if (data.scope === "tooth") {
      if (!data.toothNumber) issue("toothNumber", "toothNumber is required for a single-tooth item");
      if (data.region) issue("region", "region only applies to a quadrant or arch item");
      if (data.teeth?.length) issue("teeth", "teeth only applies to a multi-tooth item — use toothNumber");
      return;
    }

    if (data.toothNumber) issue("toothNumber", `A ${data.scope} item covers several teeth — send them in teeth, not toothNumber`);
    if (data.surfaces?.length) issue("surfaces", "surfaces only apply to a single-tooth item");

    if (data.scope === "teeth" && teeth.length < 2) issue("teeth", "A group of teeth needs at least 2 teeth");
    if (teeth.length < 1) issue("teeth", "teeth must list the teeth this item covers");

    if (data.scope === "quadrant") {
      if (!QUADRANT_REGIONS.includes(data.region as QuadrantRegion)) {
        issue("region", `region must be one of ${QUADRANT_REGIONS.join(", ")} for a quadrant`);
      } else if (teeth.some((t) => quadrantRegionOf(t) !== data.region)) {
        issue("teeth", `Every tooth must be in the ${data.region} quadrant`);
      }
    } else if (data.scope === "arch") {
      if (!ARCH_REGIONS.includes(data.region as ArchRegion)) {
        issue("region", `region must be one of ${ARCH_REGIONS.join(", ")} for an arch`);
      } else if (teeth.some((t) => archRegionOf(t) !== data.region)) {
        issue("teeth", `Every tooth must be in the ${data.region} arch`);
      }
    } else if (data.region) {
      issue("region", "region only applies to a quadrant or arch item");
    }
  });

export const updatePlanItemSchema = z
  .object({
    status: z.enum(["proposed", "accepted", "in_progress", "completed", "cancelled"]).optional(),
    agreedPrice: money.optional(),
    priceOverrideReason: z.string().optional(),
    priority: z.number().int().optional(),
    phase: z.number().int().positive().optional(),
    notes: z.string().optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: "At least one field must be provided",
  });

// POST /treatment-plans/{id}/phases/{phase}/appointment — books the visit
// for every plan item sharing that phase, in one shared-path booking (see
// bookPhaseAppointment in treatment.service.ts). startTime/durationMinutes
// are optional the same way they are on POST /appointments.
export const bookPhaseAppointmentSchema = z.object({
  date: z.coerce.date(),
  startTime: z.string().regex(HH_MM_REGEX, "startTime must be in HH:MM 24h format").optional(),
  durationMinutes: z.number().int().positive().optional(),
  appointmentType: z.enum(APPOINTMENT_TYPES).optional(),
  notes: z.string().optional(),
});

export const listTreatmentPlansQuerySchema = z.object({
  patientId: z.string().uuid().optional(),
  status: z.enum(["proposed", "active", "completed", "cancelled"]).optional(),
});

const TREATMENT_IMAGE_KINDS = ["xray", "photo", "scan", "other"] as const;
const TREATMENT_IMAGE_STAGES = ["before", "during", "after"] as const;

// Multipart form fields arrive as strings; an empty field means "not given".
const formField = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((value) => (value === "" ? undefined : value), schema.optional());

// POST /treatment-plan-items/{itemId}/images (multipart/form-data) — the
// metadata applies to every file in the request.
export const uploadTreatmentImagesSchema = z.object({
  kind: formField(z.enum(TREATMENT_IMAGE_KINDS)),
  stage: formField(z.enum(TREATMENT_IMAGE_STAGES)),
  caption: formField(z.string().max(500)),
  takenAt: formField(z.coerce.date()),
});

export const updateTreatmentImageSchema = z
  .object({
    kind: z.enum(TREATMENT_IMAGE_KINDS).optional(),
    stage: z.enum(TREATMENT_IMAGE_STAGES).nullable().optional(),
    caption: z.string().max(500).nullable().optional(),
    takenAt: z.coerce.date().nullable().optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: "At least one field must be provided",
  });
