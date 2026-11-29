import type {
  BloodSugarType,
  EncounterVitals,
  EncounterVitalsInput,
} from "@/features/treatment/api/treatment-api";

// The pre-chart intake: vitals for this visit (stored on the encounter) and the
// patient's standing medications and allergies (stored on the patient). Fields are
// kept as typed text so a half-entered value never jumps; it's parsed on save.

export type VitalsForm = {
  bpSystolic: string;
  bpDiastolic: string;
  pulseRate: string;
  respiratoryRate: string;
  temperature: string;
  bloodSugar: string;
  bloodSugarType: BloodSugarType | "";
};

export type VitalsField = keyof VitalsForm;

export const EMPTY_VITALS: VitalsForm = {
  bpSystolic: "",
  bpDiastolic: "",
  pulseRate: "",
  respiratoryRate: "",
  temperature: "",
  bloodSugar: "",
  bloodSugarType: "",
};

export const SUGAR_TYPES: { value: BloodSugarType; label: string }[] = [
  { value: "fasting", label: "Fasting" },
  { value: "random", label: "Random" },
  { value: "post_prandial", label: "After meal" },
];

const text = (v: number | string | null | undefined) =>
  v == null ? "" : String(Number(v));

/** What's on the encounter, as form text. */
export function vitalsFormOf(v: Partial<EncounterVitals> | null | undefined): VitalsForm {
  if (!v) return EMPTY_VITALS;
  return {
    bpSystolic: text(v.bpSystolic),
    bpDiastolic: text(v.bpDiastolic),
    pulseRate: text(v.pulseRate),
    respiratoryRate: text(v.respiratoryRate),
    temperature: text(v.temperature),
    bloodSugar: text(v.bloodSugar),
    bloodSugarType: v.bloodSugarType ?? "",
  };
}

// The API's ranges (EncounterVitalsInput). They only catch obvious typos.
const RANGES: Record<Exclude<VitalsField, "bloodSugarType">, { min: number; max: number; int: boolean }> = {
  bpSystolic: { min: 50, max: 300, int: true },
  bpDiastolic: { min: 20, max: 200, int: true },
  pulseRate: { min: 20, max: 250, int: true },
  respiratoryRate: { min: 4, max: 80, int: true },
  temperature: { min: 77, max: 113, int: false },
  bloodSugar: { min: 10, max: 1500, int: false },
};

const parse = (value: string) => (value.trim() === "" ? null : Number(value.trim()));

/** Per-field problems, worded for the person typing. Empty when the form can be saved. */
export function vitalsErrors(form: VitalsForm): Partial<Record<VitalsField, string>> {
  const errors: Partial<Record<VitalsField, string>> = {};
  for (const [field, range] of Object.entries(RANGES) as [keyof typeof RANGES, (typeof RANGES)[keyof typeof RANGES]][]) {
    const n = parse(form[field]);
    if (n == null) continue;
    if (Number.isNaN(n) || (range.int && !Number.isInteger(n))) {
      errors[field] = range.int ? "Whole number" : "Number";
    } else if (field === "temperature" && n >= 25 && n < 77) {
      errors[field] = "Enter °F, not °C";
    } else if (n < range.min || n > range.max) {
      errors[field] = `${range.min}–${range.max}`;
    }
  }
  const sys = parse(form.bpSystolic);
  const dia = parse(form.bpDiastolic);
  if (!errors.bpSystolic && !errors.bpDiastolic) {
    if (sys != null && dia == null) errors.bpDiastolic = "Add diastolic";
    else if (dia != null && sys == null) errors.bpSystolic = "Add systolic";
    else if (sys != null && dia != null && sys <= dia) errors.bpSystolic = "Must be above diastolic";
  }
  if (form.bloodSugarType && parse(form.bloodSugar) == null) errors.bloodSugar = "Add a reading";
  return errors;
}

/**
 * The vitals to send. For a new encounter, only what was entered; for an existing
 * one, only what changed, with `null` for a cleared reading. BP always goes as a pair.
 */
export function vitalsPayload(form: VitalsForm, initial: VitalsForm, isNew: boolean): EncounterVitalsInput {
  const out: EncounterVitalsInput = {};
  const changed = (f: VitalsField) => isNew ? form[f] !== "" : form[f].trim() !== initial[f].trim();

  if (changed("bpSystolic") || changed("bpDiastolic")) {
    out.bpSystolic = parse(form.bpSystolic);
    out.bpDiastolic = parse(form.bpDiastolic);
  }
  if (changed("pulseRate")) out.pulseRate = parse(form.pulseRate);
  if (changed("respiratoryRate")) out.respiratoryRate = parse(form.respiratoryRate);
  if (changed("temperature")) out.temperature = parse(form.temperature);
  if (changed("bloodSugar") || changed("bloodSugarType")) {
    out.bloodSugar = parse(form.bloodSugar);
    out.bloodSugarType = out.bloodSugar == null ? null : form.bloodSugarType || null;
  }
  if (isNew) {
    // Nothing to clear on a new encounter.
    for (const key of Object.keys(out) as (keyof EncounterVitalsInput)[]) {
      if (out[key] == null) delete out[key];
    }
  }
  return out;
}

/** Trimmed, without blanks or case-insensitive repeats, in the order entered. */
export function cleanList(items: string[]) {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const item = raw.trim().replace(/\s+/g, " ");
    const key = item.toLowerCase();
    if (!item || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

export const sameList = (a: string[], b: string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

// One tap for what a dentist most needs to know about: bleeding risk, sedation and
// antibiotic interactions, and the materials used in the chair.
export const COMMON_MEDICATIONS = [
  "Aspirin",
  "Clopidogrel",
  "Warfarin",
  "Metformin",
  "Insulin",
  "Amlodipine",
  "Bisphosphonates",
  "Levothyroxine",
];

export const COMMON_ALLERGIES = [
  "Penicillin",
  "Amoxicillin",
  "Latex",
  "Lidocaine",
  "NSAIDs",
  "Sulfa drugs",
  "Chlorhexidine",
  "Iodine",
];

type Reading = { key: string; label: string; value: string; unit: string };

/** The readings a visit has, in the order they're taken. Empty when none were recorded. */
export function readingsOf(v: Partial<EncounterVitals> | null | undefined): Reading[] {
  if (!v) return [];
  const out: Reading[] = [];
  if (v.bpSystolic != null && v.bpDiastolic != null) {
    out.push({ key: "bp", label: "BP", value: `${v.bpSystolic}/${v.bpDiastolic}`, unit: "mmHg" });
  }
  if (v.pulseRate != null) out.push({ key: "pulse", label: "Pulse", value: String(v.pulseRate), unit: "bpm" });
  if (v.temperature != null) out.push({ key: "temp", label: "Temp", value: String(Number(v.temperature)), unit: "°F" });
  if (v.respiratoryRate != null) out.push({ key: "resp", label: "Resp", value: String(v.respiratoryRate), unit: "/min" });
  if (v.bloodSugar != null) {
    const type = SUGAR_TYPES.find((t) => t.value === v.bloodSugarType)?.label;
    out.push({
      key: "sugar",
      label: type ? `Sugar · ${type}` : "Sugar",
      value: String(Number(v.bloodSugar)),
      unit: "mg/dL",
    });
  }
  return out;
}
