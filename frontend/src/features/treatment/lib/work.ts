import type { ItemScope } from "@/features/treatment/api/treatment-api";
import { isMouthUnit, type Option, type WorkUnit } from "@/features/treatment/lib/catalog";
import {
  jawOf,
  quadrantOf,
  toothLabel,
  type SurfaceId,
} from "@/features/treatment/lib/dentition";
import {
  ARCH_LABEL,
  joinList,
  quadrantIdOf,
  quadrantName,
  selectedArches,
  selectedQuadrants,
  selectedTeeth,
  selectionNote,
  type QuadrantId,
  type Selection,
} from "@/features/treatment/lib/scope";
import type { ItemKind } from "@/features/treatment/lib/types";

// Turns "these picks, for this selection" into the API calls that record them. The
// rules live here, next to nothing that renders, so the form and the save agree:
//  - findings and diagnoses: one per tooth (the API needs a tooth on them)
//  - treatment priced per tooth: one plan item (one price) per tooth; a span's teeth
//    share its note
//  - treatment at one price: one plan item for the hand-picked teeth, or one per
//    quadrant, arch or the mouth, listing the teeth it covers
// A quadrant charged as one item and separate items for teeth inside it coexist: each
// is its own procedure and its own charge.

/** Whether work over several teeth is one item at one price, or an item per tooth. */
export type Pricing = "one" | "per_tooth";

/** One API call's worth of work. */
export interface WorkStep {
  /** Stable across retries, so a step already saved is never sent twice. */
  key: string;
  kind: ItemKind;
  option: Option;
  /** What the one plan item covers. Findings and diagnoses are always "tooth". */
  scope: ItemScope;
  /** "UR"… for a quadrant, "upper" | "lower" for an arch. */
  region?: string;
  /** Only for scope "tooth". */
  tooth: number | null;
  surfaces: SurfaceId[];
  /** Ties a span together. A region's coverage is in scope, region and covers instead. */
  note?: string;
  /** Who it's for, in words, for progress messages: "16", "Upper arch". */
  target: string;
  /** The teeth it records work for: the tooth itself, or the group's or region's teeth. */
  covers: number[];
}

export interface WorkPlan {
  steps: WorkStep[];
  /** One line to tell the doctor when the save won't be quite what they picked. */
  notice?: string;
}

/** What's been sent so far, kept by the form between attempts. */
export interface WorkProgress {
  /** Keys of steps fully saved. */
  done: Set<string>;
  /** Plan items created but not yet marked done, by step key. */
  created: Map<string, string>;
}

export const newProgress = (): WorkProgress => ({ done: new Set(), created: new Map() });

export interface WorkInput {
  selection: Selection;
  /** Only used for a single tooth. */
  surfaces: SurfaceId[];
  finding: Option | null;
  diagnosis: Option | null;
  treatment: Option | null;
  /** Teeth drawn as missing; a bridge's pontics are the missing teeth it spans. */
  ghosts: Set<number>;
  /** For a treatment over several teeth. Defaults to `defaultPricing(treatment, scope)`. */
  pricing?: Pricing;
}

/** The unit an option is saved with: what its catalog price is for, or a span. */
export const unitOf = (option: Option): WorkUnit => option.unit ?? "tooth";

/**
 * How work over several teeth is charged unless the doctor says otherwise. A quadrant,
 * an arch or the whole mouth picked as such is one item per region (scope "quadrant"
 * with region "UL", and so on). Hand-picked teeth take one price when the catalog
 * prices the work per quadrant, arch or mouth (or it's a span, like a bridge), and a
 * price per tooth otherwise.
 */
export const defaultPricing = (option: Option | null, scope?: Selection["scope"]): Pricing => {
  if (scope === "quadrant" || scope === "arch" || scope === "mouth") return "one";
  if (!option) return "per_tooth";
  const unit = unitOf(option);
  return isMouthUnit(unit) || unit === "span" ? "one" : "per_tooth";
};

/** "14–16" within one quadrant (low to high); across the midline, the way the chart reads. */
const rangeText = (teeth: number[]) => {
  if (teeth.length < 2) return teeth.map(toothLabel).join("");
  const oneQuadrant = teeth.every((t) => quadrantOf(t) === quadrantOf(teeth[0]));
  const ends = oneQuadrant ? [...teeth].sort((a, b) => a - b) : teeth;
  return `${toothLabel(ends[0])}–${toothLabel(ends[ends.length - 1])}`;
};

/**
 * The note every tooth of a span carries, e.g. "Bridge 14–16 (abutments 14, 16; pontic 15)".
 * A bridge's pontics are the missing teeth it spans; with none drawn missing, the teeth
 * between the two ends.
 */
export function spanNote(label: string, teeth: number[], ghosts: Set<number>): string {
  const range = rangeText(teeth);
  // Within one quadrant teeth read low to high; across the midline, as the chart reads.
  const oneQuadrant = teeth.every((t) => quadrantOf(t) === quadrantOf(teeth[0]));
  const list = (ts: number[]) =>
    (oneQuadrant ? [...ts].sort((a, b) => a - b) : ts).map(toothLabel).join(", ");
  if (/bridge/i.test(label) && teeth.length >= 2) {
    let pontics = teeth.filter((t) => ghosts.has(t));
    if (pontics.length === 0 || pontics.length === teeth.length) pontics = teeth.slice(1, -1);
    const abutments = teeth.filter((t) => !pontics.includes(t));
    const parts = [`abutments ${list(abutments)}`];
    if (pontics.length) parts.push(`${pontics.length === 1 ? "pontic" : "pontics"} ${list(pontics)}`);
    return `${label} ${range} (${parts.join("; ")})`;
  }
  return `${label} ${range} (${list(teeth)})`;
}

const perTooth = (
  kind: ItemKind,
  option: Option,
  teeth: number[],
  surfaces: SurfaceId[],
  note?: string,
): WorkStep[] =>
  teeth.map((tooth) => ({
    key: `${kind === "procedure" ? "treatment" : kind}:${option.id}:${tooth}`,
    kind,
    option,
    scope: "tooth" as const,
    tooth,
    surfaces,
    note,
    target: toothLabel(tooth),
    covers: [tooth],
  }));

/**
 * One item, at one price, for a group of teeth, a quadrant, an arch or the mouth. The API
 * keeps what it covers, so only a span (a bridge's abutments and pontics) needs a note.
 */
const oneItem = (
  kind: ItemKind,
  option: Option,
  scope: Exclude<ItemScope, "tooth">,
  target: string,
  covers: number[],
  region?: string,
  note?: string,
): WorkStep => ({
  key: `treatment:${option.id}:${scope}:${region ?? ""}:${covers.join(",")}`,
  kind,
  option,
  scope,
  region,
  tooth: null,
  surfaces: [],
  note,
  target,
  covers,
});

/**
 * The plan items one treatment needs across a selection.
 *  - one tooth, or priced per tooth: an item per tooth (a span's teeth share its note)
 *  - one price, hand-picked teeth: one item for them all
 *  - one price, quadrant / arch: one item per quadrant or arch picked
 *  - one price, full mouth: one item for the mouth, even for work the catalog prices
 *    per quadrant or arch
 * Teeth drawn as missing aren't counted in a region; a hand-picked group keeps them,
 * since a bridge's pontics are its missing teeth.
 */
function treatmentSteps(
  treatment: Option,
  selection: Selection,
  surfaces: SurfaceId[],
  ghosts: Set<number>,
  pricing: Pricing,
): WorkStep[] {
  const teeth = selectedTeeth(selection);
  if (!teeth.length) return [];
  // Everything charted is carried out at this visit; saving it completes it.
  const kind: ItemKind = "procedure";
  const unit = unitOf(treatment);
  const span = unit === "span" ? spanNote(treatment.label, teeth, ghosts) : undefined;

  if (selection.scope === "tooth" || teeth.length === 1) {
    return perTooth(kind, treatment, teeth, surfaces);
  }
  if (pricing === "per_tooth") return perTooth(kind, treatment, teeth, [], span);

  if (selection.scope === "teeth") {
    return [oneItem(kind, treatment, "teeth", span ?? selectionNote(selection), teeth, undefined, span)];
  }

  const present = teeth.filter((t) => !ghosts.has(t));
  const region = present.length ? present : teeth;
  const byQuadrant = () => {
    const quadrants: QuadrantId[] =
      selection.scope === "quadrant" ? selection.quadrants : selectedQuadrants(selection);
    return quadrants
      .map((q) => ({ q, covers: region.filter((t) => quadrantIdOf(t) === q) }))
      .filter(({ covers }) => covers.length)
      .map(({ q, covers }) => oneItem(kind, treatment, "quadrant", `${quadrantName(q)} quadrant`, covers, q));
  };
  const byArch = () =>
    selectedArches(selection)
      .map((jaw) => ({ jaw, covers: region.filter((t) => jawOf(t) === jaw) }))
      .filter(({ covers }) => covers.length)
      .map(({ jaw, covers }) => oneItem(kind, treatment, "arch", ARCH_LABEL[jaw], covers, jaw));

  // Full mouth picked as such is one item for the mouth (scope "mouth"), whatever unit
  // the catalog prices the work in.
  if (selection.scope === "mouth") {
    return [oneItem(kind, treatment, "mouth", selectionNote(selection), region)];
  }
  if (selection.scope === "quadrant" || unit === "quadrant") return byQuadrant();
  if (selection.scope === "arch" || unit === "arch") return byArch();
  return [oneItem(kind, treatment, "mouth", selectionNote(selection), region)];
}

/** Every call needed to record the picks for the selection, finding first, then diagnosis, then treatment. */
export function planWork(input: WorkInput): WorkPlan {
  const { selection, finding, diagnosis, treatment, ghosts } = input;
  const teeth = selectedTeeth(selection);
  const single = selection.scope === "tooth";
  // Surfaces only mean something on one tooth.
  const surfacesFor = (option: Option) =>
    single && option.scope === "surface" ? input.surfaces : [];

  const steps: WorkStep[] = [];
  if (finding) steps.push(...perTooth("finding", finding, teeth, surfacesFor(finding)));
  if (diagnosis) steps.push(...perTooth("diagnosis", diagnosis, teeth, surfacesFor(diagnosis)));
  if (!treatment) return { steps };
  const pricing = input.pricing ?? defaultPricing(treatment, selection.scope);
  return { steps: [...steps, ...treatmentSteps(treatment, selection, surfacesFor(treatment), ghosts, pricing)] };
}

/** One tooth's line in the Teeth grid: its own finding, diagnosis and treatment. */
export interface ToothEntry {
  finding: Option | null;
  diagnosis: Option | null;
  treatment: Option | null;
}

export const emptyEntry = (): ToothEntry => ({
  finding: null,
  diagnosis: null,
  treatment: null,
});

/**
 * The Teeth grid, where each tooth has its own picks. Findings and diagnoses go on their
 * own tooth. Teeth given the same treatment are saved together,
 * so a bridge picked on 14, 15 and 16 is still one span, and scaling picked on several
 * teeth is still one item for the mouth.
 */
export function planTeeth(input: {
  selection: Selection;
  entries: Record<number, ToothEntry>;
  ghosts: Set<number>;
  /** For teeth sharing a treatment. Defaults to each treatment's `defaultPricing`. */
  pricing?: Pricing;
}): WorkPlan {
  const { selection, entries, ghosts } = input;
  const teeth = selectedTeeth(selection);
  const entry = (t: number) => entries[t] ?? emptyEntry();

  const steps: WorkStep[] = [];
  for (const kind of ["finding", "diagnosis"] as const) {
    for (const t of teeth) {
      const option = entry(t)[kind];
      if (option) steps.push(...perTooth(kind, option, [t], []));
    }
  }

  const groups = new Map<string, { option: Option; teeth: number[] }>();
  for (const t of teeth) {
    const { treatment } = entry(t);
    if (!treatment) continue;
    const group = groups.get(treatment.id) ?? { option: treatment, teeth: [] };
    group.teeth.push(t);
    groups.set(treatment.id, group);
  }
  for (const group of groups.values()) {
    steps.push(
      ...treatmentSteps(
        group.option,
        { ...selection, scope: "teeth", teeth: group.teeth },
        [],
        ghosts,
        input.pricing ?? defaultPricing(group.option),
      ),
    );
  }
  return { steps };
}

const KIND_NOUN: Record<ItemKind, string> = {
  finding: "finding",
  diagnosis: "diagnosis",
  treatment: "treatment",
  procedure: "treatment",
};

/**
 * What a save managed, in words: "Saved 14 and 15; 16 failed: …". With several kinds in
 * play it names them: "Saved the finding on 14, 15 and 16; the treatment on 16 failed: …".
 */
export function describeProgress(
  steps: WorkStep[],
  saved: WorkStep[],
  failed: WorkStep | undefined,
  error: string,
): string {
  const kinds = new Set(steps.map((s) => KIND_NOUN[s.kind]));
  const failedText = failed
    ? kinds.size > 1
      ? `the ${KIND_NOUN[failed.kind]} on ${failed.target} failed`
      : `${failed.target} failed`
    : "it failed";
  if (steps.length === 1) return error;
  if (saved.length === 0) return `Nothing was saved; ${failedText}: ${error}`;

  const byKind = new Map<string, string[]>();
  for (const s of saved) byKind.set(KIND_NOUN[s.kind], [...(byKind.get(KIND_NOUN[s.kind]) ?? []), s.target]);
  const savedText =
    kinds.size > 1
      ? joinList([...byKind].map(([noun, targets]) => `the ${noun} on ${joinList(targets)}`))
      : joinList(saved.map((s) => s.target));
  return `Saved ${savedText}; ${failedText}: ${error}`;
}
