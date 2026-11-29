import { z } from "zod";
import { toothCodeSchema } from "@/lib/tooth";
import { IMPRESSION_MATERIALS, MATERIALS_SENT } from "@/modules/lab/lab.specs";

export const LAB_TREATMENT_TYPES = [
  "crown",
  "bridge",
  "veneer",
  "inlay_onlay",
  "post_core",
  "implant_crown",
  "implant_bridge",
  "implant_supported",
  "complete_denture",
  "partial_denture",
  "night_guard",
  "retainer",
  "aligner",
  "surgical_guide",
  "temporary",
  "repair_reline",
  "other",
] as const;

export const LAB_CASE_STATUSES = [
  "draft",
  "ordered",
  "sent_to_lab",
  "in_progress",
  "ready",
  "received",
  "delivered",
  "cancelled",
] as const;

const PRIORITIES = ["normal", "urgent", "same_day"] as const;
const PAYMENT_METHODS = ["cash", "card", "upi", "bank_transfer", "insurance", "other"] as const;

const money = z.coerce.number().positive();
const materialSentValues = MATERIALS_SENT.map((o) => o.value) as [string, ...string[]];
const impressionMaterialValues = IMPRESSION_MATERIALS.map((o) => o.value) as [string, ...string[]];

const atLeastOneField = (data: Record<string, unknown>) => Object.values(data).some((v) => v !== undefined);

// ---- Catalog (Org Admin) ----

export const createLabItemSchema = z.object({
  treatmentType: z.enum(LAB_TREATMENT_TYPES),
  name: z.string().trim().min(1),
  basePrice: money.optional(),
});

// basePrice: null clears it (no minimum charge for this item any more).
export const updateLabItemSchema = z
  .object({
    treatmentType: z.enum(LAB_TREATMENT_TYPES).optional(),
    name: z.string().trim().min(1).optional(),
    basePrice: money.nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine(atLeastOneField, { message: "At least one field must be provided" });

const labFields = {
  contactPerson: z.string().trim().min(1).optional(),
  phone: z.string().trim().min(1).optional(),
  email: z.string().trim().email().optional(),
  address: z.string().trim().min(1).optional(),
  notes: z.string().optional(),
};

export const createLabSchema = z.object({ name: z.string().trim().min(1), ...labFields });

export const updateLabSchema = z
  .object({ name: z.string().trim().min(1).optional(), ...labFields, isActive: z.boolean().optional() })
  .refine(atLeastOneField, { message: "At least one field must be provided" });

// ---- Cases ----

// `specifications` is only shape-checked here (an object) — its contents
// depend on the chosen lab item's treatment type, which isn't known until
// the service looks the item up, so lab.specs.ts validates it there.
const caseCommonFields = {
  toothNumbers: z.array(toothCodeSchema).max(32).optional(),
  quantity: z.number().int().min(1).max(100).optional(),
  specifications: z.record(z.unknown()),
  materialsSent: z.array(z.enum(materialSentValues)).optional(),
  impressionMaterial: z.enum(impressionMaterialValues).optional(),
  impressionDisinfected: z.boolean().optional(),
  priority: z.enum(PRIORITIES).optional(),
  tryInRequired: z.boolean().optional(),
  expectedReturnDate: z.coerce.date().optional(),
  notes: z.string().optional(),
  patientCharge: money,
};

// doctorId is only honoured for an Org Admin placing an order on a doctor's
// behalf — a Doctor always orders as themselves (lab.service.ts).
// submit: true places the order straight away (status "ordered") instead
// of saving a draft.
export const createLabCaseSchema = z.object({
  patientId: z.string().uuid(),
  labItemId: z.string().uuid(),
  treatmentPlanItemId: z.string().uuid().optional(),
  doctorId: z.string().uuid().optional(),
  submit: z.boolean().optional(),
  ...caseCommonFields,
});

export const updateLabCaseSchema = z
  .object({
    ...caseCommonFields,
    specifications: caseCommonFields.specifications.optional(),
    patientCharge: money.optional(),
    expectedReturnDate: z.coerce.date().nullable().optional(),
  })
  .refine(atLeastOneField, { message: "At least one field must be provided" });

export const assignLabSchema = z.object({
  labId: z.string().uuid(),
  labCost: money,
  expectedReturnDate: z.coerce.date().optional(),
});

export const changeLabCaseStatusSchema = z
  .object({
    status: z.enum(LAB_CASE_STATUSES),
    note: z.string().optional(),
  })
  .refine((data) => data.status !== "cancelled" || Boolean(data.note?.trim()), {
    message: "A note (cancel reason) is required when cancelling",
    path: ["note"],
  });

export const recordLabPaymentSchema = z.object({
  type: z.enum(["payment", "refund"]).optional(),
  method: z.enum(PAYMENT_METHODS).optional(),
  amount: money,
  reference: z.string().optional(),
  notes: z.string().optional(),
  paidAt: z.coerce.date().optional(),
});
