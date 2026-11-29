import { z } from "zod";

// Reliable tooth identification — FDI/ISO-3950 notation.
//
// Every place a tooth is recorded in this app (findings, diagnoses, dental
// chart entries, treatment plan items) previously stored `toothNumber` as
// free text with no validation, which is how "17", "1.7", "UR7", "17 " etc.
// all end up meaning the same tooth but never matching each other in a
// query. FDI notation fixes this by encoding BOTH the quadrant AND
// permanent-vs-primary dentition in a single two-digit code, so one
// canonical string is enough (no need for separate quadrant/dentition
// columns) as long as every write is validated against it:
//
//   first digit  = quadrant (1-4 permanent, 5-8 primary)
//   second digit = position within the quadrant, counting from the midline
//                  (1-8 for permanent teeth, 1-5 for primary teeth)
//
// Permanent quadrants: 1 = upper right, 2 = upper left, 3 = lower left,
// 4 = lower right. Primary quadrants: 5 = upper right, 6 = upper left,
// 7 = lower left, 8 = lower right. Quadrants are always named from the
// PATIENT's own left/right, per dental convention — not the viewer's.
//
// Primary teeth are also commonly displayed as Palmer letters A-E per
// quadrant (central incisor = A ... second molar = E), which is exactly
// the "Upper left: A B C D E" layout this maps to — position 1=A, 2=B,
// 3=C, 4=D, 5=E. This module is the only place that mapping lives; the
// canonical stored value is always the FDI code, never the letter.

export type DentitionType = "permanent" | "primary";
export type Quadrant = "upper_right" | "upper_left" | "lower_left" | "lower_right";

const QUADRANT_BY_DIGIT: Record<string, { dentitionType: DentitionType; quadrant: Quadrant }> = {
  "1": { dentitionType: "permanent", quadrant: "upper_right" },
  "2": { dentitionType: "permanent", quadrant: "upper_left" },
  "3": { dentitionType: "permanent", quadrant: "lower_left" },
  "4": { dentitionType: "permanent", quadrant: "lower_right" },
  "5": { dentitionType: "primary", quadrant: "upper_right" },
  "6": { dentitionType: "primary", quadrant: "upper_left" },
  "7": { dentitionType: "primary", quadrant: "lower_left" },
  "8": { dentitionType: "primary", quadrant: "lower_right" },
};

const QUADRANT_DIGIT: Record<DentitionType, Record<Quadrant, string>> = {
  permanent: { upper_right: "1", upper_left: "2", lower_left: "3", lower_right: "4" },
  primary: { upper_right: "5", upper_left: "6", lower_left: "7", lower_right: "8" },
};

const PALMER_LETTERS = ["A", "B", "C", "D", "E"] as const;

export interface ToothDescription {
  code: string;
  dentitionType: DentitionType;
  quadrant: Quadrant;
  /** 1-8 for permanent, 1-5 for primary — position from the midline. */
  position: number;
  /** Palmer letter (A-E), only present for primary teeth. */
  palmerLetter: string | null;
  /** Human-readable label, e.g. "Upper Left C" or "Upper Right 6". */
  label: string;
}

const QUADRANT_LABEL: Record<Quadrant, string> = {
  upper_right: "Upper Right",
  upper_left: "Upper Left",
  lower_left: "Lower Left",
  lower_right: "Lower Right",
};

export function isValidToothCode(code: string): boolean {
  return describeTooth(code) !== null;
}

export function describeTooth(code: string): ToothDescription | null {
  if (!/^[1-8][1-8]$/.test(code)) return null;

  const [quadrantDigit, positionDigit] = code.split("");
  const info = QUADRANT_BY_DIGIT[quadrantDigit];
  const position = Number(positionDigit);

  const maxPosition = info.dentitionType === "permanent" ? 8 : 5;
  if (position < 1 || position > maxPosition) return null;

  const palmerLetter = info.dentitionType === "primary" ? PALMER_LETTERS[position - 1] : null;
  const label = `${QUADRANT_LABEL[info.quadrant]} ${palmerLetter ?? position}`;

  return { code, dentitionType: info.dentitionType, quadrant: info.quadrant, position, palmerLetter, label };
}

// Reverse lookup for a UI built around quadrant + Palmer letter (primary)
// or quadrant + position number (permanent) rather than typing the raw FDI
// code directly.
export function toothCodeFromQuadrantAndPosition(
  dentitionType: DentitionType,
  quadrant: Quadrant,
  position: number,
): string {
  return `${QUADRANT_DIGIT[dentitionType][quadrant]}${position}`;
}

export function toothCodeFromPalmerLetter(quadrant: Quadrant, letter: string): string | null {
  const position = PALMER_LETTERS.indexOf(letter.toUpperCase() as (typeof PALMER_LETTERS)[number]);
  if (position === -1) return null;
  return toothCodeFromQuadrantAndPosition("primary", quadrant, position + 1);
}

// Shared validation for every `toothNumber` field across the clinical,
// dental-chart, and treatment modules — rejects anything that isn't a real
// FDI code (catches typos, other notations, stray whitespace) instead of
// accepting arbitrary free text.
export const toothCodeSchema = z
  .string()
  .refine(isValidToothCode, { message: "Must be a valid FDI tooth code (e.g. \"16\" or \"61\")" });

// Regions a treatment plan item can cover as a whole (one item, one price)
// instead of tooth by tooth. Quadrants use the short ids the frontend's
// chart uses; a primary tooth belongs to the same corner as its permanent
// counterpart (quadrant 5 = UR, like 1).
export const QUADRANT_REGIONS = ["UR", "UL", "LL", "LR"] as const;
export const ARCH_REGIONS = ["upper", "lower"] as const;
export type QuadrantRegion = (typeof QUADRANT_REGIONS)[number];
export type ArchRegion = (typeof ARCH_REGIONS)[number];

const REGION_OF_QUADRANT: Record<Quadrant, QuadrantRegion> = {
  upper_right: "UR",
  upper_left: "UL",
  lower_left: "LL",
  lower_right: "LR",
};

export function quadrantRegionOf(code: string): QuadrantRegion | null {
  const tooth = describeTooth(code);
  return tooth ? REGION_OF_QUADRANT[tooth.quadrant] : null;
}

export function archRegionOf(code: string): ArchRegion | null {
  const tooth = describeTooth(code);
  if (!tooth) return null;
  return tooth.quadrant.startsWith("upper") ? "upper" : "lower";
}

// Every valid code, in a stable order — the full reference table a
// frontend can render its tooth picker from (see GET /teeth/reference)
// instead of hardcoding the FDI scheme client-side.
export function allTeeth(): ToothDescription[] {
  const quadrants: Quadrant[] = ["upper_right", "upper_left", "lower_left", "lower_right"];
  const teeth: ToothDescription[] = [];
  for (const dentitionType of ["permanent", "primary"] as const) {
    for (const quadrant of quadrants) {
      const max = dentitionType === "permanent" ? 8 : 5;
      for (let position = 1; position <= max; position++) {
        const code = toothCodeFromQuadrantAndPosition(dentitionType, quadrant, position);
        teeth.push(describeTooth(code)!);
      }
    }
  }
  return teeth;
}
