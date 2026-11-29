import type { ItemKind } from "@/features/treatment/lib/types";

/**
 * How an option is placed on a tooth:
 *  - surface: pick any of the tooth's surfaces (several allowed)
 *  - whole:   the whole tooth, nothing to pick
 */
export type Scope = "surface" | "whole";

/**
 * How a piece of work maps to the API when it covers more than one tooth:
 *  - tooth:    one record per tooth (filling, RCT, crown, extraction)
 *  - span:     one plan item per tooth, tied together by a shared note (bridge, splinting)
 *  - quadrant: one plan item per quadrant, with no tooth (deep scaling)
 *  - arch:     one plan item per arch, with no tooth (complete denture)
 *  - mouth:    one plan item for the whole mouth, with no tooth (scaling, OPG)
 * Findings and diagnoses always save per tooth, since the API needs one; their unit
 * only decides which scopes they are offered first for.
 */
export type WorkUnit = "tooth" | "span" | "quadrant" | "arch" | "mouth";

/** Work that is saved without a tooth number. */
export const isMouthUnit = (unit: WorkUnit) =>
  unit === "quadrant" || unit === "arch" || unit === "mouth";

/** One pick in the finding, diagnosis, treatment or procedure list. */
export interface Option {
  /** The catalog id, or a throwaway id for something typed in. */
  id: string;
  label: string;
  scope: Scope;
  /** Typed in by the doctor rather than picked from the catalog. */
  custom?: boolean;
  /** Also add it to the clinic's catalog when saved, so it is offered next time. */
  saveToCatalog?: boolean;
  /** Recorded as done the moment it is saved (a procedure carried out today). */
  doneNow?: boolean;
  /** The clinic's usual fee, for treatments and procedures. */
  defaultPrice?: number | null;
  /** How it is saved across several teeth. Missing means one per tooth. */
  unit?: WorkUnit;
  /** The catalog procedure must have a tooth, so it can't be saved for the whole mouth. */
  requiresTooth?: boolean;
}

export const KIND_META: Record<
  ItemKind,
  { label: string; plural: string; color: string; hint: string }
> = {
  finding: {
    label: "Finding",
    plural: "Findings",
    color: "#FF9F0A",
    hint: "What you see on this tooth",
  },
  diagnosis: {
    label: "Diagnosis",
    plural: "Diagnoses",
    color: "#FF453A",
    hint: "What is wrong with this tooth",
  },
  treatment: {
    label: "Treatment",
    plural: "Treatments",
    color: "#0A84FF",
    hint: "What will be done",
  },
  procedure: {
    label: "Procedure",
    plural: "Procedures",
    color: "#BF5AF2",
    hint: "What was done today",
  },
};

/** Colour of a completed item, on the tooth and in lists. */
export const DONE_COLOR = "#30D158";

// --- Chief complaint, history, examination ------------------------------------

export const COMPLAINTS = [
  "Tooth pain",
  "Sensitivity",
  "Swelling",
  "Bleeding gums",
  "Broken tooth",
  "Cavity",
  "Loose tooth",
  "Bad breath",
  "Missing tooth",
  "Food lodgement",
  "Cosmetic concern",
  "Braces / alignment",
  "Routine check-up",
  "Cleaning",
];

export const COMPLAINT_DURATIONS = [
  "Today",
  "2–3 days",
  "1 week",
  "1 month",
  "Over 3 months",
];

export const HISTORY_GROUPS: {
  key: "medical" | "allergies" | "medications" | "dental" | "habits";
  title: string;
  options: string[];
}[] = [
  {
    key: "medical",
    title: "Medical",
    options: [
      "Diabetes",
      "Hypertension",
      "Heart disease",
      "Asthma",
      "Thyroid",
      "Bleeding disorder",
      "Epilepsy",
      "Pregnant",
      "Kidney disease",
    ],
  },
  {
    key: "allergies",
    title: "Allergies",
    options: ["Penicillin", "Sulfa", "Latex", "Local anaesthetic", "NSAIDs", "Iodine"],
  },
  {
    key: "medications",
    title: "Medications",
    options: [
      "Blood thinners",
      "Antihypertensives",
      "Insulin / antidiabetics",
      "Steroids",
      "Bisphosphonates",
    ],
  },
  {
    key: "dental",
    title: "Dental",
    options: [
      "Previous RCT",
      "Previous extraction",
      "Orthodontic treatment",
      "Implants",
      "Gum treatment",
      "Reaction to anaesthesia",
    ],
  },
  {
    key: "habits",
    title: "Habits",
    options: [
      "Smoking",
      "Tobacco chewing",
      "Alcohol",
      "Bruxism",
      "Nail biting",
      "Mouth breathing",
    ],
  },
];

export const EXAM_GROUPS: { title: string; options: string[] }[] = [
  { title: "Oral hygiene", options: ["Good", "Fair", "Poor"] },
  {
    title: "Gingiva",
    options: ["Healthy", "Inflamed", "Bleeding", "Recession", "Hyperplasia"],
  },
  {
    title: "Soft tissue",
    options: ["Normal", "Ulcer", "White patch", "Red patch", "Swelling", "Sinus tract"],
  },
  {
    title: "Occlusion",
    options: ["Class I", "Class II", "Class III", "Crossbite", "Open bite", "Deep bite"],
  },
  {
    title: "TMJ & nodes",
    options: ["TMJ normal", "TMJ click", "Restricted opening", "Nodes palpable"],
  },
  {
    title: "Calculus & stains",
    options: ["No calculus", "Mild calculus", "Heavy calculus", "Stains"],
  },
];

export const DRUGS: {
  drug: string;
  dose: string;
  frequency: string;
  duration: string;
}[] = [
  { drug: "Amoxicillin", dose: "500 mg", frequency: "TDS", duration: "5 days" },
  { drug: "Amox + Clav", dose: "625 mg", frequency: "BD", duration: "5 days" },
  { drug: "Metronidazole", dose: "400 mg", frequency: "TDS", duration: "5 days" },
  { drug: "Azithromycin", dose: "500 mg", frequency: "OD", duration: "3 days" },
  { drug: "Ibuprofen", dose: "400 mg", frequency: "TDS", duration: "3 days" },
  { drug: "Paracetamol", dose: "650 mg", frequency: "SOS", duration: "3 days" },
  { drug: "Diclofenac", dose: "50 mg", frequency: "BD", duration: "3 days" },
  { drug: "Chlorhexidine 0.2%", dose: "10 ml rinse", frequency: "BD", duration: "7 days" },
  { drug: "Pantoprazole", dose: "40 mg", frequency: "OD", duration: "5 days" },
];

export const FREQUENCIES = ["OD", "BD", "TDS", "QID", "SOS", "HS"];
export const DURATIONS = ["1 day", "3 days", "5 days", "7 days", "10 days", "14 days"];

export const NOTE_SNIPPETS = [
  "Patient counselled",
  "Consent taken",
  "Anaesthesia: 2% lignocaine",
  "Post-op instructions given",
  "Advised radiograph",
  "Patient anxious",
  "Review after 1 week",
  "Referred to specialist",
];
/** A treatment or procedure is priced and belongs to a phase; findings and diagnoses are neither. */
export const isWork = (kind: ItemKind) => kind === "treatment" || kind === "procedure";

/**
 * The price differs from the item's usual fee, so the API wants to know why. An item
 * with no usual fee (typed in, or not priced in the catalog) can take any price.
 */
export const priceNeedsReason = (defaultPrice: number | null | undefined, price: string) =>
  defaultPrice != null && price.trim() !== "" && Number(price) !== defaultPrice;

/**
 * The lists the chart has always offered. They are shown next to the catalog's own and
 * recorded as typed text; the doctor can still add new ones, which join the catalog.
 * A catalog entry of the same name replaces the built-in one.
 */
export const BUILT_IN_OPTIONS: Record<
  ItemKind,
  { label: string; scope: Scope; unit?: WorkUnit }[]
> = {
  "finding": [
    {
      "label": "Suspected caries",
      "scope": "surface"
    },
    {
      "label": "Discolouration",
      "scope": "surface"
    },
    {
      "label": "Enamel defect",
      "scope": "surface"
    },
    {
      "label": "Wear facet",
      "scope": "surface"
    },
    {
      "label": "Crack line",
      "scope": "surface"
    },
    {
      "label": "Fracture",
      "scope": "surface"
    },
    {
      "label": "Existing filling",
      "scope": "surface"
    },
    {
      "label": "Defective restoration",
      "scope": "surface"
    },
    {
      "label": "Calculus",
      "scope": "surface"
    },
    {
      "label": "Recession",
      "scope": "surface"
    },
    {
      "label": "Bleeding on probing",
      "scope": "surface"
    },
    {
      "label": "Furcation involvement",
      "scope": "surface"
    },
    {
      "label": "Existing crown",
      "scope": "whole"
    },
    {
      "label": "Existing bridge",
      "scope": "whole"
    },
    {
      "label": "Existing implant",
      "scope": "whole"
    },
    {
      "label": "Root canal treated",
      "scope": "whole"
    },
    {
      "label": "Missing",
      "scope": "whole"
    },
    {
      "label": "Impacted",
      "scope": "whole"
    },
    {
      "label": "Retained root",
      "scope": "whole"
    },
    {
      "label": "Over-retained primary tooth",
      "scope": "whole"
    },
    {
      "label": "Tender to percussion",
      "scope": "whole"
    },
    {
      "label": "Mobility grade I",
      "scope": "whole"
    },
    {
      "label": "Mobility grade II",
      "scope": "whole"
    },
    {
      "label": "Mobility grade III",
      "scope": "whole"
    },
    {
      "label": "Generalised calculus",
      "scope": "whole",
      "unit": "mouth"
    },
    {
      "label": "Generalised attrition",
      "scope": "whole",
      "unit": "mouth"
    },
    {
      "label": "Missing teeth",
      "scope": "whole",
      "unit": "span"
    },
    {
      "label": "Mobility",
      "scope": "whole",
      "unit": "span"
    }
  ],
  "diagnosis": [
    {
      "label": "Initial caries",
      "scope": "surface"
    },
    {
      "label": "Moderate caries",
      "scope": "surface"
    },
    {
      "label": "Deep caries",
      "scope": "surface"
    },
    {
      "label": "Recurrent caries",
      "scope": "surface"
    },
    {
      "label": "Root caries",
      "scope": "surface"
    },
    {
      "label": "Enamel fracture",
      "scope": "surface"
    },
    {
      "label": "Crown fracture",
      "scope": "surface"
    },
    {
      "label": "Crown-root fracture",
      "scope": "surface"
    },
    {
      "label": "Cracked tooth",
      "scope": "surface"
    },
    {
      "label": "Attrition",
      "scope": "surface"
    },
    {
      "label": "Abrasion",
      "scope": "surface"
    },
    {
      "label": "Erosion",
      "scope": "surface"
    },
    {
      "label": "Abfraction",
      "scope": "surface"
    },
    {
      "label": "Dentinal hypersensitivity",
      "scope": "surface"
    },
    {
      "label": "Reversible pulpitis",
      "scope": "whole"
    },
    {
      "label": "Irreversible pulpitis",
      "scope": "whole"
    },
    {
      "label": "Pulp necrosis",
      "scope": "whole"
    },
    {
      "label": "Previously treated",
      "scope": "whole"
    },
    {
      "label": "Acute apical periodontitis",
      "scope": "whole"
    },
    {
      "label": "Chronic apical periodontitis",
      "scope": "whole"
    },
    {
      "label": "Periapical abscess",
      "scope": "whole"
    },
    {
      "label": "Periapical granuloma",
      "scope": "whole"
    },
    {
      "label": "Gingivitis",
      "scope": "whole",
      "unit": "mouth"
    },
    {
      "label": "Chronic periodontitis",
      "scope": "whole",
      "unit": "mouth"
    },
    {
      "label": "Aggressive periodontitis",
      "scope": "whole",
      "unit": "mouth"
    },
    {
      "label": "Periodontal abscess",
      "scope": "whole"
    },
    {
      "label": "Gingival recession",
      "scope": "whole"
    },
    {
      "label": "Impacted tooth",
      "scope": "whole"
    },
    {
      "label": "Partially erupted",
      "scope": "whole"
    },
    {
      "label": "Malposed tooth",
      "scope": "whole"
    },
    {
      "label": "Missing tooth",
      "scope": "whole"
    },
    {
      "label": "Pericoronitis",
      "scope": "whole"
    }
  ],
  "treatment": [
    {
      "label": "Composite filling",
      "scope": "surface"
    },
    {
      "label": "Glass ionomer filling",
      "scope": "surface"
    },
    {
      "label": "Amalgam filling",
      "scope": "surface"
    },
    {
      "label": "Inlay / Onlay",
      "scope": "surface"
    },
    {
      "label": "Core build-up",
      "scope": "surface"
    },
    {
      "label": "Veneer",
      "scope": "surface"
    },
    {
      "label": "Scaling & root planing",
      "scope": "surface"
    },
    {
      "label": "Curettage",
      "scope": "surface"
    },
    {
      "label": "Gingivectomy",
      "scope": "surface"
    },
    {
      "label": "Flap surgery",
      "scope": "surface"
    },
    {
      "label": "Pit & fissure sealant",
      "scope": "surface"
    },
    {
      "label": "Fluoride varnish",
      "scope": "surface"
    },
    {
      "label": "Desensitising agent",
      "scope": "surface"
    },
    {
      "label": "Preventive resin",
      "scope": "surface"
    },
    {
      "label": "Root canal treatment",
      "scope": "whole"
    },
    {
      "label": "Re-root canal treatment",
      "scope": "whole"
    },
    {
      "label": "Pulpotomy",
      "scope": "whole"
    },
    {
      "label": "Pulpectomy",
      "scope": "whole"
    },
    {
      "label": "Pulp capping",
      "scope": "whole"
    },
    {
      "label": "Apexification",
      "scope": "whole"
    },
    {
      "label": "Crown (Zirconia)",
      "scope": "whole"
    },
    {
      "label": "Crown (PFM)",
      "scope": "whole"
    },
    {
      "label": "Crown (Metal)",
      "scope": "whole"
    },
    {
      "label": "Post & core",
      "scope": "whole"
    },
    {
      "label": "Bridge abutment",
      "scope": "whole"
    },
    {
      "label": "Pontic",
      "scope": "whole"
    },
    {
      "label": "Implant crown",
      "scope": "whole"
    },
    {
      "label": "Simple extraction",
      "scope": "whole"
    },
    {
      "label": "Surgical extraction",
      "scope": "whole"
    },
    {
      "label": "Impaction removal",
      "scope": "whole"
    },
    {
      "label": "Implant placement",
      "scope": "whole"
    },
    {
      "label": "Bone graft",
      "scope": "whole"
    },
    {
      "label": "Apicectomy",
      "scope": "whole"
    },
    {
      "label": "Root resection",
      "scope": "whole"
    },
    {
      "label": "Bleaching",
      "scope": "whole"
    },
    {
      "label": "Bonding",
      "scope": "whole"
    },
    {
      "label": "Bracket placement",
      "scope": "whole"
    },
    {
      "label": "Splinting",
      "scope": "whole",
      "unit": "span"
    },
    {
      "label": "Night guard",
      "scope": "whole",
      "unit": "arch"
    },
    {
      "label": "Scaling & polishing",
      "scope": "whole",
      "unit": "mouth"
    },
    {
      "label": "Oral prophylaxis",
      "scope": "whole",
      "unit": "mouth"
    },
    {
      "label": "Deep scaling / root planing",
      "scope": "whole",
      "unit": "quadrant"
    },
    {
      "label": "Fluoride application",
      "scope": "whole",
      "unit": "mouth"
    },
    {
      "label": "Full-mouth X-ray (OPG)",
      "scope": "whole",
      "unit": "mouth"
    },
    {
      "label": "Complete denture",
      "scope": "whole",
      "unit": "arch"
    },
    {
      "label": "Immediate denture",
      "scope": "whole",
      "unit": "arch"
    },
    {
      "label": "Denture reline",
      "scope": "whole",
      "unit": "arch"
    },
    {
      "label": "Denture repair",
      "scope": "whole",
      "unit": "arch"
    },
    {
      "label": "Partial denture (acrylic)",
      "scope": "whole",
      "unit": "span"
    },
    {
      "label": "Partial denture (cast)",
      "scope": "whole",
      "unit": "span"
    },
    {
      "label": "Bridge",
      "scope": "whole",
      "unit": "span"
    }
  ],
  "procedure": [
    {
      "label": "Restoration placed",
      "scope": "surface"
    },
    {
      "label": "Scaling",
      "scope": "surface"
    },
    {
      "label": "Polishing",
      "scope": "surface"
    },
    {
      "label": "Sealant applied",
      "scope": "surface"
    },
    {
      "label": "Extraction done",
      "scope": "whole"
    },
    {
      "label": "Access opening",
      "scope": "whole"
    },
    {
      "label": "Working length taken",
      "scope": "whole"
    },
    {
      "label": "Biomechanical preparation",
      "scope": "whole"
    },
    {
      "label": "Obturation",
      "scope": "whole"
    },
    {
      "label": "Crown preparation",
      "scope": "whole"
    },
    {
      "label": "Impression taken",
      "scope": "whole"
    },
    {
      "label": "Crown cemented",
      "scope": "whole"
    },
    {
      "label": "Temporary dressing",
      "scope": "whole"
    },
    {
      "label": "Suture removal",
      "scope": "whole"
    }
  ]
};

/** The unit a built-in option of this name carries, so a catalog entry of the same name keeps it. */
export const builtInUnit = (kind: ItemKind, label: string): WorkUnit | undefined =>
  BUILT_IN_OPTIONS[kind].find((o) => o.label.toLowerCase() === label.toLowerCase())?.unit;
