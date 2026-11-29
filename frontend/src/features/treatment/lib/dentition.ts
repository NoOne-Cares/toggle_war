// FDI two-digit notation. Permanent quadrants: 1 upper right, 2 upper left,
// 3 lower left, 4 lower right. Primary quadrants: 5 upper right,
// 6 upper left, 7 lower left, 8 lower right — same layout, one tooth digit
// higher than 5. Quadrant 1 sits on the viewer's left (the patient's right).

export type Jaw = "upper" | "lower";
export type ToothKind = "incisor" | "canine" | "premolar" | "molar";
export type Dentition = "permanent" | "primary";

export type SurfaceId =
  | "mesial"
  | "distal"
  | "occlusal"
  | "incisal"
  | "buccal"
  | "lingual"
  | "cervical"
  | "root"
  | "whole";

export const quadrantOf = (fdi: number) => Math.floor(fdi / 10);
export const positionOf = (fdi: number) => fdi % 10;
export const isPrimary = (fdi: number) => quadrantOf(fdi) >= 5;

const UPPER_QUADRANTS = new Set([1, 2, 5, 6]);
const RIGHT_SIDE_QUADRANTS = new Set([1, 4, 5, 8]);

export const jawOf = (fdi: number): Jaw => (UPPER_QUADRANTS.has(quadrantOf(fdi)) ? "upper" : "lower");

/** +1 toward the midline on the viewer's left side (quadrants 1/4/5/8), else -1. */
export const mesialSignOf = (fdi: number) => (RIGHT_SIDE_QUADRANTS.has(quadrantOf(fdi)) ? 1 : -1);

export function kindOf(fdi: number): ToothKind {
  const p = positionOf(fdi);
  if (isPrimary(fdi)) {
    // No premolars in a primary dentition: positions 4 and 5 are the two primary molars.
    if (p <= 2) return "incisor";
    if (p === 3) return "canine";
    return "molar";
  }
  if (p <= 2) return "incisor";
  if (p === 3) return "canine";
  if (p <= 5) return "premolar";
  return "molar";
}

export const isAnterior = (fdi: number) => kindOf(fdi) === "incisor" || kindOf(fdi) === "canine";
export const bitingSurfaceOf = (fdi: number): "incisal" | "occlusal" =>
  isAnterior(fdi) ? "incisal" : "occlusal";

/** Viewer's left → right, as a dentist reads a chart. */
export const UPPER_ROW = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
export const LOWER_ROW = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];
export const ALL_TEETH = [...UPPER_ROW, ...LOWER_ROW];

/** 20 primary teeth: 5 per quadrant, no premolars. */
export const PRIMARY_UPPER_ROW = [55, 54, 53, 52, 51, 61, 62, 63, 64, 65];
export const PRIMARY_LOWER_ROW = [85, 84, 83, 82, 81, 71, 72, 73, 74, 75];
export const PRIMARY_ALL_TEETH = [...PRIMARY_UPPER_ROW, ...PRIMARY_LOWER_ROW];

export const rowsFor = (dentition: Dentition) =>
  dentition === "permanent" ? [UPPER_ROW, LOWER_ROW] : [PRIMARY_UPPER_ROW, PRIMARY_LOWER_ROW];
export const allTeethFor = (dentition: Dentition) =>
  dentition === "permanent" ? ALL_TEETH : PRIMARY_ALL_TEETH;

export const QUADRANT_LABEL: Record<number, string> = {
  1: "Upper right",
  2: "Upper left",
  3: "Lower left",
  4: "Lower right",
  5: "Upper right (primary)",
  6: "Upper left (primary)",
  7: "Lower left (primary)",
  8: "Lower right (primary)",
};

const KIND_NAME: Record<ToothKind, string[]> = {
  incisor: ["Central incisor", "Lateral incisor"],
  canine: ["Canine"],
  premolar: ["First premolar", "Second premolar"],
  molar: ["First molar", "Second molar", "Third molar"],
};

const PRIMARY_KIND_NAME: Record<ToothKind, string[]> = {
  incisor: ["Primary central incisor", "Primary lateral incisor"],
  canine: ["Primary canine"],
  premolar: [],
  molar: ["First primary molar", "Second primary molar"],
};

/** Letter for a primary tooth, A to T across the mouth: 55 to 51 is A to E, 61 to 65 is F to J,
 *  75 to 71 is K to O, 81 to 85 is P to T. */
export const primaryLetter = (fdi: number) => {
  const pos = positionOf(fdi);
  const quadrant = Math.floor(fdi / 10);
  const index =
    quadrant === 5 ? 5 - pos : quadrant === 6 ? 5 + pos - 1 : quadrant === 7 ? 10 + 5 - pos : 15 + pos - 1;
  return String.fromCharCode(65 + index);
};

/** How a tooth is written for the doctor: FDI for a permanent tooth, letter for a primary one. */
export const toothLabel = (fdi: number) => (isPrimary(fdi) ? primaryLetter(fdi) : `${fdi}`);

export function toothName(fdi: number) {
  const kind = kindOf(fdi);
  if (isPrimary(fdi)) {
    const first = kind === "molar" ? 4 : 1;
    return PRIMARY_KIND_NAME[kind][positionOf(fdi) - first];
  }
  const first = kind === "incisor" ? 1 : kind === "canine" ? 3 : kind === "premolar" ? 4 : 6;
  return KIND_NAME[kind][positionOf(fdi) - first];
}

/** Surfaces offered for a tooth, in the order a dentist reaches for them. */
export function surfacesFor(fdi: number): SurfaceId[] {
  return isAnterior(fdi)
    ? ["mesial", "distal", "buccal", "lingual", "incisal", "cervical", "root"]
    : ["mesial", "distal", "occlusal", "buccal", "lingual", "cervical", "root"];
}

export function surfaceLabel(surface: SurfaceId, fdi: number) {
  switch (surface) {
    case "buccal":
      return isAnterior(fdi) ? "Labial" : "Buccal";
    case "lingual":
      return jawOf(fdi) === "upper" ? "Palatal" : "Lingual";
    case "occlusal":
      return "Occlusal";
    case "incisal":
      return "Incisal";
    case "mesial":
      return "Mesial";
    case "distal":
      return "Distal";
    case "cervical":
      return "Cervical";
    case "root":
      return "Root";
    case "whole":
      return "Whole tooth";
  }
}

/** Short letter for chips on the odontogram: M D O B L … */
export const SURFACE_LETTER: Record<SurfaceId, string> = {
  mesial: "M",
  distal: "D",
  occlusal: "O",
  incisal: "I",
  buccal: "B",
  lingual: "L",
  cervical: "C",
  root: "R",
  whole: "All",
};
