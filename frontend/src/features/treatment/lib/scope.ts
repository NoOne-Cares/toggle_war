import type { Option } from "@/features/treatment/lib/catalog";
import {
  jawOf,
  quadrantOf,
  rowsFor,
  toothLabel,
  type Dentition,
  type Jaw,
} from "@/features/treatment/lib/dentition";

// What a piece of work applies to: one tooth, a hand-picked set, whole quadrants,
// arches, or the whole mouth. Quadrants and arches are kept by name rather than as
// teeth, and resolve to the teeth of the selection's dentition.

export type WorkScope = "tooth" | "teeth" | "quadrant" | "arch" | "mouth";

export const SCOPES: { value: WorkScope; label: string }[] = [
  { value: "tooth", label: "Tooth" },
  { value: "teeth", label: "Teeth" },
  { value: "quadrant", label: "Quadrant" },
  { value: "mouth", label: "Full mouth" },
];

export type QuadrantId = "UR" | "UL" | "LL" | "LR";

/** In the order a dentist reads them: upper right round to lower right. */
export const QUADRANTS: { id: QuadrantId; label: string }[] = [
  { id: "UR", label: "Upper right" },
  { id: "UL", label: "Upper left" },
  { id: "LL", label: "Lower left" },
  { id: "LR", label: "Lower right" },
];

// FDI quadrants 1-4 are permanent, 5-8 the same corners in a primary mouth.
const QUADRANT_ID: Record<number, QuadrantId> = {
  1: "UR", 2: "UL", 3: "LL", 4: "LR",
  5: "UR", 6: "UL", 7: "LL", 8: "LR",
};
export const quadrantIdOf = (fdi: number) => QUADRANT_ID[quadrantOf(fdi)];
export const quadrantName = (id: QuadrantId) => QUADRANTS.find((q) => q.id === id)?.label ?? id;

export const ARCH_LABEL: Record<Jaw, string> = { upper: "Upper arch", lower: "Lower arch" };

export interface Selection {
  scope: WorkScope;
  dentition: Dentition;
  /** Tooth and Teeth: the teeth tapped. Ignored by the other scopes. */
  teeth: number[];
  quadrants: QuadrantId[];
  arches: Jaw[];
}

/** Viewer's left to right, upper row then lower, the way the chart reads. */
export const chartOrder = (teeth: Iterable<number>, dentition: Dentition) => {
  const order = rowsFor(dentition).flat();
  return [...new Set(teeth)]
    .filter((t) => order.includes(t))
    .sort((a, b) => order.indexOf(a) - order.indexOf(b));
};

/** Every tooth the selection covers, in chart order. Teeth drawn as missing are included. */
export function selectedTeeth(s: Selection): number[] {
  const all = rowsFor(s.dentition).flat();
  switch (s.scope) {
    case "tooth":
    case "teeth":
      return chartOrder(s.teeth, s.dentition);
    case "quadrant":
      return all.filter((t) => s.quadrants.includes(quadrantIdOf(t)));
    case "arch":
      return all.filter((t) => s.arches.includes(jawOf(t)));
    case "mouth":
      return all;
  }
}

/** Quadrants the selection touches, in reading order. */
export const selectedQuadrants = (s: Selection): QuadrantId[] => {
  const touched = new Set(selectedTeeth(s).map(quadrantIdOf));
  return QUADRANTS.map((q) => q.id).filter((id) => touched.has(id));
};

/** Arches the selection touches, upper first. */
export const selectedArches = (s: Selection): Jaw[] => {
  const touched = new Set(selectedTeeth(s).map(jawOf));
  return (["upper", "lower"] as const).filter((j) => touched.has(j));
};

/** "14, 15 and 16". */
export const joinList = (items: string[]) =>
  items.length <= 1
    ? items.join("")
    : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

/** Teeth as a dentist lists them: by FDI number, 11 up to 48. */
export const byNumber = (teeth: number[]) => [...teeth].sort((a, b) => a - b);

/** A short run of teeth, e.g. "14, 15, 16", trimmed on a long selection. */
const teethText = (list: number[], max = 6, teeth = byNumber(list)) =>
  teeth.length > max
    ? `${teeth.slice(0, max).map(toothLabel).join(", ")} +${teeth.length - max}`
    : teeth.map(toothLabel).join(", ");

/** The selection in words, for the panel's header: "3 teeth · 14, 15, 16", "Upper arch". */
export function selectionLabel(s: Selection): string {
  const teeth = selectedTeeth(s);
  switch (s.scope) {
    case "tooth":
      return teeth.length ? `Tooth ${toothLabel(teeth[0])}` : "No tooth";
    case "teeth":
      return teeth.length === 0
        ? "No teeth selected"
        : `${teeth.length} ${teeth.length === 1 ? "tooth" : "teeth"} · ${teethText(teeth)}`;
    case "quadrant": {
      const names = QUADRANTS.filter((q) => s.quadrants.includes(q.id)).map((q) => q.label);
      if (names.length === 0) return "No quadrant selected";
      if (names.length === 4) return "All quadrants";
      return names.length === 1 ? `${names[0]} quadrant` : `${joinList(names)} quadrants`;
    }
    case "arch":
      return s.arches.length === 2
        ? "Both arches"
        : s.arches.length === 1
          ? ARCH_LABEL[s.arches[0]]
          : "No arch selected";
    case "mouth":
      return "Full mouth";
  }
}

/** Where the work was done, for a record's note: "Teeth 14, 15, 16", "Upper arch". */
export function selectionNote(s: Selection): string {
  if (s.scope === "teeth") {
    const teeth = selectedTeeth(s);
    return `${teeth.length === 1 ? "Tooth" : "Teeth"} ${byNumber(teeth).map(toothLabel).join(", ")}`;
  }
  return selectionLabel(s);
}

/** How the Save button names the target: "Save to tooth 16", "Save to 3 teeth". */
export function saveTarget(s: Selection): string {
  const teeth = selectedTeeth(s);
  switch (s.scope) {
    case "tooth":
      return `tooth ${teeth[0] ? toothLabel(teeth[0]) : ""}`.trim();
    case "teeth":
      return teeth.length === 1 ? `tooth ${toothLabel(teeth[0])}` : `${teeth.length} teeth`;
    case "quadrant":
      return s.quadrants.length === 1
        ? `${quadrantName(s.quadrants[0]).toLowerCase()} quadrant`
        : `${s.quadrants.length} quadrants`;
    case "arch":
      return s.arches.length === 2 ? "both arches" : ARCH_LABEL[s.arches[0] ?? "upper"].toLowerCase();
    case "mouth":
      return "full mouth";
  }
}

/**
 * What a saved plan item covers, in words: "Upper right quadrant", "Lower arch",
 * "Full mouth", "Teeth 14, 15, 16". Empty for a single tooth, which the tooth shows.
 */
export function coverageLabel(item: {
  scope?: string;
  region?: string | null;
  coveredTeeth?: number[];
}): string {
  switch (item.scope) {
    case "quadrant":
      return `${quadrantName(item.region as QuadrantId)} quadrant`;
    case "arch":
      return ARCH_LABEL[item.region === "lower" ? "lower" : "upper"];
    case "mouth":
      return "Full mouth";
    case "teeth":
      return `Teeth ${byNumber(item.coveredTeeth ?? []).map(toothLabel).join(", ")}`;
    default:
      return "";
  }
}

/**
 * Work items (of the visit's plan, which leaves cancelled ones out) that already cover
 * any of these teeth with the same procedure — so a tooth already charged as part of a
 * quadrant isn't charged again by accident.
 */
export function overlappingWork<T extends {
  source: string;
  optionId: string;
  label: string;
  scope?: string;
  coveredTeeth?: number[];
  tooth: number | null;
}>(items: T[], option: { id: string; label: string }, teeth: number[]): T[] {
  const wanted = new Set(teeth);
  // A typed-in or built-in pick has a throwaway id, so the name is what matches it.
  const same = (i: T) =>
    (option.id && i.optionId === option.id) || i.label.toLowerCase() === option.label.toLowerCase();
  return items.filter(
    (i) =>
      i.source === "plan_item" &&
      same(i) &&
      (i.coveredTeeth?.length ? i.coveredTeeth : i.tooth === null ? [] : [i.tooth]).some((t) =>
        wanted.has(t),
      ),
  );
}

/**
 * Whether an option suits a scope, so the picker can offer those first: a bridge for
 * several teeth, scaling or a complete denture for an arch or the whole mouth.
 */
export function fitsScope(option: Option, scope: WorkScope): boolean {
  const unit = option.unit ?? "tooth";
  switch (scope) {
    case "tooth":
      return unit === "tooth";
    case "teeth":
      return unit === "span";
    case "quadrant":
      return unit === "quadrant" || unit === "mouth";
    case "arch":
    case "mouth":
      return unit === "arch" || unit === "quadrant" || unit === "mouth";
  }
}
