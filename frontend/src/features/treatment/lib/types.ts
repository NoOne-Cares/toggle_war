import type { ItemScope } from "@/features/treatment/api/treatment-api";
import type { Dentition, SurfaceId } from "@/features/treatment/lib/dentition";

// Patient → Appointment → Encounter → Tooth → { surface, finding, diagnosis, treatment }.
// The server owns the encounter, findings, diagnoses, plan items and payments; these
// types are the shape the chart works with, built from them in `lib/visit.ts`. Only
// what the API has no endpoint for (prescriptions, images, notes, the history and exam
// checklists) is kept in the browser — see `LocalVisit`.

export type ItemKind = "finding" | "diagnosis" | "treatment" | "procedure";
export type ItemStatus = "pending" | "done";
/** Which endpoint an item lives behind. Findings and diagnoses can't be edited or removed. */
export type ItemSource = "finding" | "diagnosis" | "plan_item";

export interface PlanItem {
  id: string;
  source: ItemSource;
  kind: ItemKind;
  /** The phase number as a string. Empty for findings and diagnoses, which have no phase. */
  phaseId: string;
  /**
   * Permanent and primary teeth never share a number (11-48 vs 51-85), so this is
   * derived from `tooth`; it is kept on the item so a primary record can never be
   * read as a permanent one.
   */
  dentition?: Dentition;
  /**
   * FDI number, permanent or primary depending on `dentition`. Empty for work on a
   * quadrant, an arch or the whole mouth, which the note describes instead.
   */
  tooth: number | null;
  /**
   * What one item, at one price, covers: a tooth, or a group of teeth, a quadrant, an
   * arch or the whole mouth. Only plan items have it; findings and diagnoses are per tooth.
   */
  scope?: ItemScope;
  /** "UR" | "UL" | "LL" | "LR" for a quadrant, "upper" | "lower" for an arch. */
  region?: string | null;
  /** Every tooth the item covers; [tooth] for one tooth. */
  coveredTeeth?: number[];
  /** Empty means the whole tooth. */
  surfaces: SurfaceId[];
  /** Catalog id, or empty for a typed-in value. */
  optionId: string;
  label: string;
  category: string;
  status: ItemStatus;
  /** What the patient is charged, for plan items. */
  price?: string;
  /** The catalog's fee when the item was added; a different price needs a reason. */
  defaultPrice?: string | null;
  priceReason?: string | null;
  /** Ties the teeth of a bridge or splint together, or names the region of toothless work. */
  note?: string | null;
  /** Finished during this visit, whichever visit planned it. It is billed today. */
  doneThisVisit?: boolean;
  /** The visit it was recorded in. Findings and diagnoses always belong to the open one. */
  encounterId?: string | null;
  createdAt: string;
  completedAt?: string;
}

export interface Phase {
  /** The phase number as a string. */
  id: string;
  name: string;
  completed: boolean;
  completedAt?: string;
}

export interface Prescription {
  id: string;
  drug: string;
  dose: string;
  frequency: string;
  duration: string;
}

export interface ClinicalNote {
  id: string;
  text: string;
  tooth?: number;
  createdAt: string;
}

export interface VisitImage {
  id: string;
  name: string;
  tooth?: number;
  dataUrl: string;
}

export type PaymentMethod = "Cash" | "Card" | "UPI" | "Bank transfer" | "Insurance" | "Other";

export interface Payment {
  paid: boolean;
  method?: PaymentMethod;
  /** Amount collected, as typed. */
  amount?: string;
  /** A transaction or reference number. */
  reference?: string;
}

export interface History {
  medical: string[];
  allergies: string[];
  medications: string[];
  dental: string[];
  habits: string[];
}

/** What the API can't hold yet, kept per appointment in the browser. */
export interface LocalVisit {
  /** Which odontogram is showing. Switching never touches saved data either way. */
  dentition: Dentition;
  chiefComplaints: string[];
  complaintDuration?: string;
  complaintSeverity?: number;
  history: History;
  /** Allergies and medications on the patient's record were copied in. */
  seeded?: boolean;
  /** General (whole-mouth) examination findings. */
  examination: string[];
  prescriptions: Prescription[];
  notes: ClinicalNote[];
  images: VisitImage[];
  /** Phase numbers added before anything is planned in them. */
  phases: number[];
  activePhase: number;
  /** What was recorded when the visit was closed, so a retry doesn't charge twice. */
  payment?: Payment;
}

/** The chart's view of one visit: server data and `LocalVisit`, side by side. */
export interface TreatmentPlan extends Omit<LocalVisit, "phases" | "activePhase"> {
  appointmentId: string;
  patientId: string;
  encounterId: string;
  planId: string;
  status: "open" | "completed";
  /** When this visit began; lab items ordered since then are this visit's. */
  startedAt: string;
  completedAt?: string;
  phases: Phase[];
  activePhaseId: string;
  items: PlanItem[];
}

export const emptyHistory = (): History => ({
  medical: [],
  allergies: [],
  medications: [],
  dental: [],
  habits: [],
});

export const emptyLocalVisit = (): LocalVisit => ({
  dentition: "permanent",
  chiefComplaints: [],
  history: emptyHistory(),
  examination: [],
  prescriptions: [],
  notes: [],
  images: [],
  phases: [],
  activePhase: 1,
});
