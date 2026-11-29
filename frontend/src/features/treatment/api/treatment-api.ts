import { api } from "@/lib/axios";

/** What the API accepts for `surfaces`. The chart also draws cervical and root, which it can't store. */
export const API_SURFACES = [
  "mesial",
  "distal",
  "occlusal",
  "buccal",
  "lingual",
  "incisal",
  "whole",
] as const;
export type ApiSurface = (typeof API_SURFACES)[number];
export const isApiSurface = (value: string): value is ApiSurface =>
  (API_SURFACES as readonly string[]).includes(value);

// --- Catalogs (global list + this organization's own additions) -------------------

export type CatalogFinding = {
  id: string;
  organizationId: string | null;
  categoryId: string | null;
  name: string;
  isActive: boolean;
};

export type CatalogDiagnosis = CatalogFinding & { code: string | null };

export type CatalogProcedure = {
  id: string;
  organizationId: string | null;
  categoryId: string;
  name: string;
  code: string | null;
  requiresTooth: boolean;
  requiresSurface: boolean;
  /** Decimal string, e.g. "1500.00". */
  defaultPrice: string | null;
  /** What defaultPrice is the price for: one tooth, quadrant, arch or the whole mouth. */
  pricingUnit?: PricingUnit;
  isActive: boolean;
};

export type PricingUnit = "tooth" | "quadrant" | "arch" | "mouth";

/**
 * What one plan item (one price) covers. "tooth" has a toothNumber; the others list
 * their teeth in coveredTeeth, and a quadrant or arch names it in region.
 */
export type ItemScope = "tooth" | "teeth" | "quadrant" | "arch" | "mouth";

// --- Encounter, findings, diagnoses -------------------------------------------------

export type EncounterStatus = "in_progress" | "completed" | "cancelled";

export type BloodSugarType = "fasting" | "random" | "post_prandial";

/** Vitals as stored on an encounter. Temperature (°F) and blood sugar (mg/dL) are decimal strings. */
export type EncounterVitals = {
  bpSystolic: number | null;
  bpDiastolic: number | null;
  pulseRate: number | null;
  respiratoryRate: number | null;
  temperature: string | null;
  bloodSugar: string | null;
  bloodSugarType: BloodSugarType | null;
};

/**
 * Vitals as sent (EncounterVitalsInput): every field optional, `null` clears one.
 * BP goes as a pair with systolic above diastolic; bloodSugarType needs a reading.
 */
export type EncounterVitalsInput = Partial<{
  bpSystolic: number | null;
  bpDiastolic: number | null;
  pulseRate: number | null;
  respiratoryRate: number | null;
  temperature: number | null;
  bloodSugar: number | null;
  bloodSugarType: BloodSugarType | null;
}>;

export type Encounter = Partial<EncounterVitals> & {
  id: string;
  organizationId: string;
  patientId: string;
  doctorId: string;
  appointmentId: string | null;
  status: EncounterStatus;
  chiefComplaint: string | null;
  notes: string | null;
  startedAt: string;
  completedAt: string | null;
};

export type ToothFinding = {
  id: string;
  encounterId: string;
  patientId: string;
  toothNumber: string;
  surfaces: ApiSurface[];
  findingId: string | null;
  finding: string;
  recordedAt: string;
};

export type ToothDiagnosis = {
  id: string;
  encounterId: string;
  patientId: string;
  toothNumber: string;
  surfaces: ApiSurface[];
  diagnosisId: string | null;
  customDiagnosis: string | null;
  notes: string | null;
  recordedAt: string;
};

// --- Treatment plan -------------------------------------------------------------------

export type PlanStatus = "proposed" | "active" | "completed" | "cancelled";
export type PlanItemStatus =
  | "proposed"
  | "accepted"
  | "in_progress"
  | "completed"
  | "cancelled";

export type ApiPlan = {
  id: string;
  patientId: string;
  status: PlanStatus;
  estimatedVisits: number | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ApiPlanItem = {
  id: string;
  treatmentPlanId: string;
  encounterId: string | null;
  diagnosisId: string | null;
  scope: ItemScope;
  toothNumber: string | null;
  /** "UR" | "UL" | "LL" | "LR" for a quadrant, "upper" | "lower" for an arch. */
  region: string | null;
  /** FDI codes the item applies to; [toothNumber] for a single tooth. */
  coveredTeeth: string[];
  surfaces: ApiSurface[];
  procedureId: string | null;
  customProcedureLabel: string | null;
  defaultPrice: string | null;
  agreedPrice: string;
  priceOverrideReason: string | null;
  priority: number;
  /** Which visit of the plan this is planned for, from 1. */
  phase: number;
  status: PlanItemStatus;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ApiPlanDetail = ApiPlan & { items: ApiPlanItem[] };

export type ImageKind = "xray" | "photo" | "scan" | "other";

/** An X-ray or photo attached to a plan item (TreatmentItemImage). `url` is always a JPEG. */
export type TreatmentItemImage = {
  id: string;
  treatmentPlanItemId: string;
  patientId: string;
  kind: ImageKind;
  stage: "before" | "during" | "after" | null;
  caption: string | null;
  takenAt: string | null;
  url: string;
  sizeBytes: number;
  uploadedAt: string;
  uploadedBy?: { id: string; firstName: string; lastName: string };
};

export type AddFindingPayload = {
  toothNumber: string;
  surfaces: ApiSurface[];
  finding: string;
  findingId?: string;
  saveToCatalog?: boolean;
};

export type AddDiagnosisPayload = {
  toothNumber: string;
  surfaces: ApiSurface[];
  diagnosisId?: string;
  customDiagnosis?: string;
  saveToCatalog?: boolean;
};

export type AddPlanItemPayload = {
  encounterId: string;
  /** Defaults to "tooth". Any other scope is one item, at one price, for all its teeth. */
  scope?: ItemScope;
  /** Only for scope "tooth". */
  toothNumber?: string;
  /** Quadrant ("UR"…) or arch ("upper" | "lower"); only for those scopes. */
  region?: string;
  /** The teeth a non-tooth item covers. */
  teeth?: string[];
  surfaces?: ApiSurface[];
  procedureId?: string;
  customProcedureLabel?: string;
  saveToCatalog?: boolean;
  agreedPrice?: number;
  priceOverrideReason?: string;
  phase: number;
  notes?: string;
};

export type UpdatePlanItemPayload = Partial<{
  status: PlanItemStatus;
  agreedPrice: number;
  priceOverrideReason: string;
  phase: number;
  notes: string;
}>;

// --- Tooth history, billing -------------------------------------------------------------

export type ToothHistoryEntry = {
  kind: "finding" | "diagnosis" | "chart_entry" | "treatment_plan_item";
  at: string;
  /** The full record; its shape depends on `kind`. */
  detail: Record<string, unknown>;
};

export type PaymentMethodApi =
  | "cash"
  | "card"
  | "upi"
  | "bank_transfer"
  | "insurance"
  | "other";

export type RecordPaymentPayload = {
  treatmentPlanId?: string;
  type?: "payment" | "refund";
  method: PaymentMethodApi;
  amount: number;
  notes?: string;
};

export type ApiPayment = {
  id: string;
  patientId: string;
  treatmentPlanId: string | null;
  type: "payment" | "refund";
  method: PaymentMethodApi;
  /** Decimal string, e.g. "1000.00". */
  amount: string;
  notes: string | null;
  recordedById: string;
  recordedAt: string;
};

export type Balance = {
  /** Billable treatment plan items. */
  treatmentCharged?: number;
  /** Lab cases that are placed (not draft or cancelled). */
  labCharged?: number;
  /** treatmentCharged + labCharged. */
  totalCharged: number;
  totalPaid: number;
  totalRefunded: number;
  balanceDue: number;
};

/** One row of GET /teeth/reference: every FDI code the API accepts, with its label. */
export type ToothReference = {
  code: string;
  dentitionType: "permanent" | "primary";
  quadrant: "upper_right" | "upper_left" | "lower_left" | "lower_right";
  position: number;
  palmerLetter: string | null;
  /** e.g. "Upper Right 6", "Upper Left C". */
  label: string;
};

type Envelope<T> = { data: T };
const unwrap = <T>(res: { data: Envelope<T> }) => res.data.data;

export const treatmentApi = {
  teethReference: () =>
    api.get<Envelope<ToothReference[]>>("/teeth/reference").then(unwrap),

  findingsCatalog: () =>
    api.get<Envelope<CatalogFinding[]>>("/findings/catalog").then(unwrap),
  diagnosesCatalog: () =>
    api.get<Envelope<CatalogDiagnosis[]>>("/diagnoses/catalog").then(unwrap),
  proceduresCatalog: () =>
    api.get<Envelope<CatalogProcedure[]>>("/procedures/catalog").then(unwrap),

  /** GET /encounters for one patient. */
  encounters: (patientId: string) =>
    api
      .get<Envelope<Encounter[]>>("/encounters", { params: { patientId } })
      .then(unwrap),
  /** POST /encounters. Also moves the linked appointment to in_consultation. */
  startEncounter: (
    body: {
      patientId: string;
      doctorId: string;
      appointmentId: string;
    } & EncounterVitalsInput,
  ) => api.post<Envelope<Encounter>>("/encounters", body).then(unwrap),
  /** PATCH /encounters/{id}: only while in progress. */
  updateEncounter: (
    id: string,
    body: Partial<{ chiefComplaint: string; notes: string }> & EncounterVitalsInput,
  ) => api.patch<Envelope<Encounter>>(`/encounters/${id}`, body).then(unwrap),
  completeEncounter: (id: string) =>
    api.patch<Envelope<Encounter>>(`/encounters/${id}/complete`).then(unwrap),

  findings: (encounterId: string) =>
    api
      .get<Envelope<ToothFinding[]>>(`/encounters/${encounterId}/findings`)
      .then(unwrap),
  addFinding: (encounterId: string, body: AddFindingPayload) =>
    api
      .post<Envelope<ToothFinding>>(`/encounters/${encounterId}/findings`, body)
      .then(unwrap),
  diagnoses: (encounterId: string) =>
    api
      .get<Envelope<ToothDiagnosis[]>>(`/encounters/${encounterId}/diagnoses`)
      .then(unwrap),
  addDiagnosis: (encounterId: string, body: AddDiagnosisPayload) =>
    api
      .post<Envelope<ToothDiagnosis>>(
        `/encounters/${encounterId}/diagnoses`,
        body,
      )
      .then(unwrap),

  plans: (patientId: string) =>
    api
      .get<Envelope<ApiPlan[]>>("/treatment-plans", { params: { patientId } })
      .then(unwrap),
  createPlan: (body: { patientId: string; estimatedVisits?: number }) =>
    api.post<Envelope<ApiPlan>>("/treatment-plans", body).then(unwrap),
  plan: (id: string) =>
    api.get<Envelope<ApiPlanDetail>>(`/treatment-plans/${id}`).then(unwrap),
  /** GET /treatment-plans/{id}/images: every item's images, oldest first. */
  planImages: (planId: string) =>
    api
      .get<Envelope<TreatmentItemImage[]>>(`/treatment-plans/${planId}/images`)
      .then(unwrap),
  /** POST /treatment-plan-items/{itemId}/images: up to 10 images, 15 MB each, all or none. */
  uploadImages: (itemId: string, files: File[], kind: ImageKind = "photo") => {
    const form = new FormData();
    for (const file of files) form.append("images", file);
    form.append("kind", kind);
    return api
      .post<Envelope<TreatmentItemImage[]>>(`/treatment-plan-items/${itemId}/images`, form, {
        headers: { "Content-Type": "multipart/form-data" },
      })
      .then(unwrap);
  },
  /** DELETE /treatment-plan-items/{itemId}/images/{imageId}: the uploader or an admin. */
  deleteImage: (itemId: string, imageId: string) =>
    api.delete(`/treatment-plan-items/${itemId}/images/${imageId}`).then(() => undefined),
  updatePlan: (
    id: string,
    body: Partial<{ status: PlanStatus; estimatedVisits: number; notes: string }>,
  ) => api.patch<Envelope<ApiPlan>>(`/treatment-plans/${id}`, body).then(unwrap),
  addPlanItem: (planId: string, body: AddPlanItemPayload) =>
    api
      .post<Envelope<ApiPlanItem>>(`/treatment-plans/${planId}/items`, body)
      .then(unwrap),
  updatePlanItem: (itemId: string, body: UpdatePlanItemPayload) =>
    api
      .patch<Envelope<ApiPlanItem>>(`/treatment-plan-items/${itemId}`, body)
      .then(unwrap),

  /** GET /patients/{id}/dental-chart/history/{tooth}: everything ever recorded on one tooth. */
  toothHistory: (patientId: string, tooth: string) =>
    api
      .get<Envelope<ToothHistoryEntry[]>>(
        `/patients/${patientId}/dental-chart/history/${tooth}`,
      )
      .then(unwrap),

  recordPayment: (patientId: string, body: RecordPaymentPayload) =>
    api.post(`/patients/${patientId}/payments`, body).then(() => undefined),
  /** GET /patients/{id}/payments: the payment and refund ledger. */
  payments: (patientId: string, treatmentPlanId?: string) =>
    api
      .get<Envelope<ApiPayment[]>>(`/patients/${patientId}/payments`, {
        params: treatmentPlanId ? { treatmentPlanId } : undefined,
      })
      .then(unwrap),
  balance: (patientId: string, treatmentPlanId?: string) =>
    api
      .get<Envelope<Balance>>(`/patients/${patientId}/balance`, {
        params: treatmentPlanId ? { treatmentPlanId } : undefined,
      })
      .then(unwrap),
};
