import { DONE_COLOR, KIND_META } from "@/features/treatment/lib/catalog";
import {
  SURFACE_LETTER,
  isPrimary,
  type Dentition,
  type SurfaceId,
} from "@/features/treatment/lib/dentition";
import type { ItemKind, PlanItem } from "@/features/treatment/lib/types";

/** Older saved items predate the dentition field; treat them as permanent. */
export const dentitionOf = (item: Pick<PlanItem, "dentition">): Dentition =>
  item.dentition ?? "permanent";

export interface SurfaceMark {
  surface: SurfaceId;
  color: string;
  /** Why it is that colour, for the legend and tooltips. */
  kind: ItemKind;
  done: boolean;
}

// When several things sit on one surface, the one that matters most wins the colour:
// finished work, then planned work, then what is wrong, then what was merely seen.
const RANK = { done: 4, treatment: 3, procedure: 3, diagnosis: 2, finding: 1 } as const;
const rank = (item: PlanItem) => (item.status === "done" ? RANK.done : RANK[item.kind]);

export const colorOf = (item: Pick<PlanItem, "kind" | "status">) =>
  item.status === "done" ? DONE_COLOR : KIND_META[item.kind].color;

/** What the whole-tooth scope resolves to on the model. */
const surfacesOf = (item: PlanItem): SurfaceId[] =>
  item.surfaces.length ? item.surfaces : ["whole"];

export function marksByTooth(items: PlanItem[], dentition: Dentition): Map<number, SurfaceMark[]> {
  const best = new Map<number, Map<SurfaceId, PlanItem>>();
  const mark = (tooth: number, item: PlanItem) => {
    const perTooth = best.get(tooth) ?? new Map<SurfaceId, PlanItem>();
    for (const surface of surfacesOf(item)) {
      const current = perTooth.get(surface);
      if (!current || rank(item) >= rank(current)) perTooth.set(surface, item);
    }
    best.set(tooth, perTooth);
  };
  for (const item of items) {
    if (item.tooth !== null) {
      if (dentitionOf(item) === dentition) mark(item.tooth, item);
      continue;
    }
    // Work on a group, quadrant, arch or the mouth marks every tooth it covers, whole.
    for (const tooth of item.coveredTeeth ?? []) {
      if ((isPrimary(tooth) ? "primary" : "permanent") === dentition) mark(tooth, item);
    }
  }
  const out = new Map<number, SurfaceMark[]>();
  for (const [tooth, surfaces] of best) {
    out.set(
      tooth,
      [...surfaces].map(([surface, item]) => ({
        surface,
        color: colorOf(item),
        kind: item.kind,
        done: item.status === "done",
      })),
    );
  }
  return out;
}

/**
 * Earlier visits' finished work under this visit's records: where both mark the same
 * surface, today's wins, so a tooth filled last year and planned for a crown today
 * reads as planned. Surfaces only the past touched keep their old colour.
 */
export function layerMarks(
  past: Map<number, SurfaceMark[]>,
  current: Map<number, SurfaceMark[]>,
): Map<number, SurfaceMark[]> {
  const out = new Map(past);
  for (const [tooth, marks] of current) {
    const covered = new Set(marks.map((m) => m.surface));
    // A whole-tooth record today covers every surface marked before.
    const kept = covered.has("whole")
      ? []
      : (past.get(tooth) ?? []).filter((m) => !covered.has(m.surface) && m.surface !== "whole");
    out.set(tooth, [...kept, ...marks]);
  }
  return out;
}

const GONE = new Set(["Missing", "Missing tooth", "Missing teeth", "Extraction done", "Retained root"]);

/** Teeth that are no longer in the mouth are drawn faint. */
export const ghostTeeth = (items: PlanItem[], dentition: Dentition) =>
  new Set(
    items.flatMap((i) =>
      GONE.has(i.label) && i.tooth !== null && dentitionOf(i) === dentition ? [i.tooth] : [],
    ),
  );

/** The distinct colours a tooth carries, for the dots under its number. */
export function dotColors(marks: SurfaceMark[] | undefined) {
  return [...new Set((marks ?? []).map((m) => m.color))];
}

/** "M O" — the surfaces as letters, for tight spots. */
export const surfaceSummary = (item: PlanItem) =>
  item.surfaces.length ? item.surfaces.map((s) => SURFACE_LETTER[s]).join(" ") : "Whole tooth";
