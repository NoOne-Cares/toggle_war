import { api } from "@/lib/axios";
import type { Page } from "@/lib/pagination";

// The Lab module (openapi tag "Lab"): an org-owned catalog of lab items, the labs
// the clinic works with, and lab cases — one order to a lab for one patient.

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
export type LabTreatmentType = (typeof LAB_TREATMENT_TYPES)[number];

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
export type LabCaseStatus = (typeof LAB_CASE_STATUSES)[number];

export type LabPriority = "normal" | "urgent" | "same_day";
export type LabPaymentMethod = "cash" | "card" | "upi" | "bank_transfer" | "insurance" | "other";

export type SelectOption = { value: string; label: string };
export type PersonRef = { id: string; firstName: string; lastName: string };

export type LabItem = {
  id: string;
  organizationId: string;
  treatmentType: LabTreatmentType;
  name: string;
  /** Decimal string; the org's reference cost. A case must charge more than this × quantity. */
  basePrice: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type LabInput = {
  name?: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
};

export type Lab = LabInput & {
  id: string;
  name: string;
  organizationId: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type LabShade = {
  system: "vita_classic" | "vita_3d_master" | "bleach" | "custom" | "match_adjacent" | "photo_attached";
  shade?: string;
  zones?: { cervical?: string; body?: string; incisal?: string };
  takenBy?: "dentist" | "lab" | "photo";
  notes?: string;
};

export type ImplantPlanRow = { toothNumber: string; diameterMm: number; lengthMm: number };

/** One specification field; which extra properties are set depends on `type`. */
export type LabFormField = {
  key: string;
  label: string;
  type: "select" | "multiselect" | "number" | "text" | "boolean" | "shade" | "teeth" | "implantPlan";
  required: boolean;
  help?: string;
  options?: SelectOption[];
  allowOther?: boolean;
  unit?: string;
  min?: number;
  max?: number;
  integer?: boolean;
  suggestions?: number[];
};

export type LabFormSchema = {
  treatmentType: LabTreatmentType;
  label: string;
  /** How toothNumbers applies: required, the minimum, and what to call it. */
  teeth: { required: boolean; min: number; label: string };
  fields: LabFormField[];
  shade: {
    systems: SelectOption[];
    vitaClassic: string[];
    bleach: string[];
    /** A VITA 3D-Master shade must match this. */
    vita3dMasterPattern: string;
    takenBy: string[];
  };
  common: { materialsSent: SelectOption[]; impressionMaterials: SelectOption[] };
};

/** A specification value, as the form holds it and the API takes it. */
export type SpecValue = string | number | boolean | string[] | LabShade | ImplantPlanRow[];
export type Specifications = Record<string, SpecValue>;

export type LabCaseInput = {
  toothNumbers?: string[];
  quantity?: number;
  specifications?: Specifications;
  materialsSent?: string[];
  impressionMaterial?: string;
  impressionDisinfected?: boolean;
  priority?: LabPriority;
  tryInRequired?: boolean;
  expectedReturnDate?: string | null;
  notes?: string;
  patientCharge?: number;
};

export type CreateLabCasePayload = LabCaseInput & {
  patientId: string;
  labItemId: string;
  specifications: Specifications;
  patientCharge: number;
  treatmentPlanItemId?: string;
  doctorId?: string;
  /** true places the order straight away ("ordered"); otherwise it's a draft. */
  submit?: boolean;
};

export type LabCase = {
  id: string;
  organizationId: string;
  caseNumber: string;
  patientId: string;
  doctorId: string;
  treatmentPlanItemId: string | null;
  labItemId: string;
  treatmentType: LabTreatmentType;
  toothNumbers: string[];
  quantity: number;
  specifications: Specifications;
  materialsSent: string[];
  impressionMaterial: string | null;
  impressionDisinfected: boolean | null;
  priority: LabPriority;
  tryInRequired: boolean;
  expectedReturnDate: string | null;
  notes: string | null;
  /** Decimal string. */
  patientCharge: string;
  itemBasePrice: string | null;
  labId: string | null;
  labCost: string | null;
  assignedById: string | null;
  assignedAt: string | null;
  sentAt: string | null;
  status: LabCaseStatus;
  cancelReason: string | null;
  createdById: string;
  createdAt: string;
  updatedAt: string;
  patient?: PersonRef;
  doctor?: PersonRef;
  labItem?: { id: string; name: string; treatmentType: LabTreatmentType };
  lab?: { id: string; name: string; phone: string | null } | null;
  labPaid?: number;
  labRefunded?: number;
  labPending?: number | null;
  labPaymentStatus?: "not_billed" | "unpaid" | "partially_paid" | "paid";
  marginAmount?: number | null;
  isBelowCost?: boolean;
};

export type LabCaseHistoryEntry = {
  id: string;
  labCaseId: string;
  fromStatus: LabCaseStatus | null;
  toStatus: LabCaseStatus;
  note: string | null;
  changedById: string;
  changedAt: string;
  changedBy?: PersonRef;
};

export type LabCaseDetail = LabCase & { statusHistory?: LabCaseHistoryEntry[] };

export type LabCaseDefaults = {
  lastShade: LabShade | null;
  lastSpecifications: Specifications | null;
  lastMaterialsSent: string[] | null;
  lastImpressionMaterial: string | null;
};

export type LabPayment = {
  id: string;
  labCaseId: string;
  type: "payment" | "refund";
  method: LabPaymentMethod;
  amount: string;
  reference: string | null;
  notes: string | null;
  paidAt: string;
  recordedById: string;
  recordedAt: string;
};

export type LabCaseFilters = {
  page?: number;
  limit?: number;
  status?: LabCaseStatus;
  patientId?: string;
  doctorId?: string;
  labId?: string;
  unassigned?: boolean;
  belowCost?: boolean;
};

type Envelope<T> = { data: T };
const unwrap = <T>(res: { data: Envelope<T> }) => res.data.data;

export const labsApi = {
  items: (params?: { treatmentType?: LabTreatmentType; includeInactive?: boolean }) =>
    api.get<Envelope<LabItem[]>>("/lab/items", { params }).then(unwrap),
  createItem: (body: { treatmentType: LabTreatmentType; name: string; basePrice?: number }) =>
    api.post<Envelope<LabItem>>("/lab/items", body).then(unwrap),
  updateItem: (
    id: string,
    body: Partial<{ treatmentType: LabTreatmentType; name: string; basePrice: number | null; isActive: boolean }>,
  ) => api.patch<Envelope<LabItem>>(`/lab/items/${id}`, body).then(unwrap),

  labs: (params?: { includeInactive?: boolean }) =>
    api.get<Envelope<Lab[]>>("/lab/labs", { params }).then(unwrap),
  createLab: (body: LabInput & { name: string }) =>
    api.post<Envelope<Lab>>("/lab/labs", body).then(unwrap),
  updateLab: (id: string, body: LabInput & { isActive?: boolean }) =>
    api.patch<Envelope<Lab>>(`/lab/labs/${id}`, body).then(unwrap),

  /** The specification form for one treatment type. */
  formSchema: (treatmentType: LabTreatmentType) =>
    api
      .get<Envelope<LabFormSchema>>("/lab/form-schema", { params: { treatmentType } })
      .then(unwrap),

  cases: (params: LabCaseFilters) =>
    api.get<Page<LabCase>>("/lab/cases", { params }).then((res) => res.data),
  patientCases: (patientId: string, params?: { page?: number; limit?: number; status?: LabCaseStatus }) =>
    api
      .get<Page<LabCase>>(`/patients/${patientId}/lab-cases`, { params })
      .then((res) => res.data),
  case: (id: string) => api.get<Envelope<LabCaseDetail>>(`/lab/cases/${id}`).then(unwrap),
  defaults: (patientId: string, labItemId?: string) =>
    api
      .get<Envelope<LabCaseDefaults>>("/lab/cases/defaults", { params: { patientId, labItemId } })
      .then(unwrap),

  createCase: (body: CreateLabCasePayload) =>
    api.post<Envelope<LabCaseDetail>>("/lab/cases", body).then(unwrap),
  updateCase: (id: string, body: LabCaseInput) =>
    api.patch<Envelope<LabCaseDetail>>(`/lab/cases/${id}`, body).then(unwrap),
  /** Moves a case along; cancelling needs a note. */
  changeStatus: (id: string, status: LabCaseStatus, note?: string) =>
    api
      .post<Envelope<LabCaseDetail>>(`/lab/cases/${id}/status`, { status, ...(note ? { note } : {}) })
      .then(unwrap),
  /** Org Admin: which lab makes it, and what the lab charges the clinic. */
  assign: (id: string, body: { labId: string; labCost: number; expectedReturnDate?: string }) =>
    api.post<Envelope<LabCaseDetail>>(`/lab/cases/${id}/assign`, body).then(unwrap),

  labPayments: (id: string) =>
    api.get<Envelope<LabPayment[]>>(`/lab/cases/${id}/lab-payments`).then(unwrap),
  recordLabPayment: (
    id: string,
    body: {
      type?: "payment" | "refund";
      method?: LabPaymentMethod;
      amount: number;
      reference?: string;
      notes?: string;
    },
  ) => api.post<Envelope<LabPayment>>(`/lab/cases/${id}/lab-payments`, body).then(unwrap),
};
