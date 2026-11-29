import type {
  ImplantPlanRow,
  LabCase,
  LabCaseStatus,
  LabFormField,
  LabFormSchema,
  LabShade,
  LabTreatmentType,
  SpecValue,
  Specifications,
} from "@/features/labs/api/labs-api";

/** Snake-case API words as a person writes them: "sent_to_lab" → "Sent to lab". */
export const words = (value: string) =>
  value.charAt(0).toUpperCase() + value.slice(1).replace(/_/g, " ");

const TYPE_LABEL: Partial<Record<LabTreatmentType, string>> = {
  inlay_onlay: "Inlay / onlay",
  post_core: "Post & core",
  implant_supported: "Implant-supported",
  repair_reline: "Repair / reline",
};
export const treatmentTypeLabel = (type: LabTreatmentType) => TYPE_LABEL[type] ?? words(type);

/** Each status has one name and one colour, everywhere (the system palette). */
export const STATUS_META: Record<LabCaseStatus, { label: string; color: string }> = {
  draft: { label: "Draft", color: "#8E8E93" },
  ordered: { label: "Ordered", color: "#0A84FF" },
  sent_to_lab: { label: "Sent to lab", color: "#5E5CE6" },
  in_progress: { label: "In progress", color: "#FF9F0A" },
  ready: { label: "Ready", color: "#30B0C7" },
  received: { label: "Received", color: "#BF5AF2" },
  delivered: { label: "Delivered", color: "#30D158" },
  cancelled: { label: "Cancelled", color: "#FF453A" },
};

/** Still somewhere between the chair and the lab. */
export const isOpenCase = (status: LabCaseStatus) =>
  status !== "delivered" && status !== "cancelled" && status !== "draft";

// Who may move a case where (POST /lab/cases/{id}/status). "owner" is the case's
// dentist or an Org Admin; "admin" is an Org Admin only. delivered and cancelled are final.
type Mover = "owner" | "admin";
const MOVES: Partial<Record<LabCaseStatus, Partial<Record<LabCaseStatus, Mover>>>> = {
  draft: { ordered: "owner", cancelled: "owner" },
  ordered: { sent_to_lab: "admin", cancelled: "owner" },
  sent_to_lab: { in_progress: "admin", ready: "admin", received: "admin", cancelled: "admin" },
  in_progress: { ready: "admin", received: "admin", cancelled: "admin" },
  ready: { received: "admin", cancelled: "admin" },
  received: { delivered: "owner", cancelled: "admin" },
};

export type Viewer = { userId: string | undefined; isAdmin: boolean };

/** The statuses this viewer may move a case to, in the order they happen. */
export function movesFor(c: Pick<LabCase, "status" | "doctorId" | "labId">, viewer: Viewer) {
  const owner = viewer.isAdmin || c.doctorId === viewer.userId;
  return Object.entries(MOVES[c.status] ?? {})
    .filter(([, who]) => (who === "admin" ? viewer.isAdmin : owner))
    .map(([to]) => to as LabCaseStatus)
    // Sending needs a lab to send it to.
    .filter((to) => to !== "sent_to_lab" || Boolean(c.labId));
}

/** What the button for a move says. */
export const MOVE_LABEL: Record<LabCaseStatus, string> = {
  draft: "Back to draft",
  ordered: "Place order",
  sent_to_lab: "Send to lab",
  in_progress: "Mark in progress",
  ready: "Mark ready",
  received: "Mark received",
  delivered: "Mark delivered",
  cancelled: "Cancel case",
};

/** A lab can be assigned while the case is on its way, not before it's ordered or after it's done. */
export const canAssign = (status: LabCaseStatus) =>
  ["ordered", "sent_to_lab", "in_progress", "ready", "received"].includes(status);

// --- Reading specifications back ---------------------------------------------------------------

const labelOf = (field: LabFormField, value: string) =>
  field.options?.find((o) => o.value === value)?.label ?? words(value);

export function shadeText(shade: LabShade, schema?: LabFormSchema) {
  const system = schema?.shade.systems.find((s) => s.value === shade.system)?.label ?? words(shade.system);
  const zones = shade.zones
    ? Object.entries(shade.zones)
        .filter(([, v]) => v)
        .map(([k, v]) => `${k} ${v}`)
        .join(", ")
    : "";
  return [
    system.replace(/ \(.*\)$/, ""),
    shade.shade,
    zones,
    shade.takenBy ? `taken by ${shade.takenBy}` : "",
    shade.notes,
  ]
    .filter(Boolean)
    .join(" · ");
}

export const implantPlanText = (rows: ImplantPlanRow[]) =>
  rows.map((r) => `${r.toothNumber}: Ø${r.diameterMm} × ${r.lengthMm} mm`).join(", ");

/** One specification value in words, using the form's own labels. */
export function specText(field: LabFormField, value: SpecValue, specs: Specifications, schema?: LabFormSchema) {
  switch (field.type) {
    case "select":
      return value === "other" ? String(specs[`${field.key}Other`] ?? "Other") : labelOf(field, String(value));
    case "multiselect":
      return (value as string[]).map((v) => labelOf(field, v)).join(", ");
    case "number":
      return `${value}${field.unit ? ` ${field.unit === "degrees" ? "°" : field.unit}` : ""}`;
    case "boolean":
      return value ? "Yes" : "No";
    case "shade":
      return shadeText(value as LabShade, schema);
    case "teeth":
      return (value as string[]).join(", ");
    case "implantPlan":
      return implantPlanText(value as ImplantPlanRow[]);
    default:
      return String(value);
  }
}

/** Is a specification value filled in, by the rules the API checks? */
export function hasValue(field: LabFormField, value: SpecValue | undefined): boolean {
  if (value === undefined || value === null) return false;
  switch (field.type) {
    case "text":
      return String(value).trim() !== "";
    case "multiselect":
    case "teeth":
    case "implantPlan":
      return (value as unknown[]).length > 0;
    case "boolean":
      return typeof value === "boolean";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "shade":
      return Boolean((value as LabShade).system);
    default:
      return value !== "";
  }
}

/**
 * Specifications ready to send: empty fields dropped, keys the form doesn't define
 * dropped (the API rejects unknown keys), an "Other" text kept only with its select.
 */
export function cleanSpecs(schema: LabFormSchema, specs: Specifications): Specifications {
  const out: Specifications = {};
  for (const field of schema.fields) {
    const value = specs[field.key];
    if (!hasValue(field, value)) continue;
    out[field.key] = value as SpecValue;
    const other = specs[`${field.key}Other`];
    if (field.type === "select" && value === "other" && typeof other === "string" && other.trim()) {
      out[`${field.key}Other`] = other.trim();
    }
  }
  return out;
}

/** Per-field messages from a 400's `details.specifications`, keyed by field. */
export function specErrors(error: unknown): Record<string, string> {
  const details = (error as { response?: { data?: { details?: { specifications?: unknown } } } })
    ?.response?.data?.details?.specifications;
  if (!details || typeof details !== "object") return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(details)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (typeof first === "string") out[key] = first;
  }
  return out;
}

/** The least a case may charge: more than the item's price × quantity, when a price is set. */
export const minimumCharge = (basePrice: string | null | undefined, quantity: number) =>
  basePrice == null ? null : Number(basePrice) * Math.max(1, quantity);
