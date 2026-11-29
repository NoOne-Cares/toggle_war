import type {
  ApiPlanDetail,
  ApiPlanItem,
  ApiSurface,
  Encounter,
  ToothDiagnosis,
  ToothFinding,
  ToothHistoryEntry,
} from "@/features/treatment/api/treatment-api";
import { SURFACE_LETTER, isPrimary, toothLabel, type SurfaceId } from "@/features/treatment/lib/dentition";
import { coverageLabel } from "@/features/treatment/lib/scope";
import type {
  LocalVisit,
  Phase,
  PlanItem,
  TreatmentPlan,
} from "@/features/treatment/lib/types";

/** Catalog names by id, so a recorded row can be shown by name. */
export type NameLookup = {
  diagnoses: Map<string, string>;
  procedures: Map<string, string>;
};

/** `whole` is how the API says "the whole tooth"; the chart says it with no surfaces. */
const surfacesFrom = (surfaces: ApiSurface[] | null | undefined): SurfaceId[] =>
  !surfaces || surfaces.includes("whole") ? [] : surfaces;

const toothFrom = (toothNumber: string) => Number(toothNumber);

const findingItem = (f: ToothFinding): PlanItem => ({
  id: f.id,
  source: "finding",
  kind: "finding",
  phaseId: "",
  dentition: isPrimary(toothFrom(f.toothNumber)) ? "primary" : "permanent",
  tooth: toothFrom(f.toothNumber),
  surfaces: surfacesFrom(f.surfaces),
  optionId: f.findingId ?? "",
  label: f.finding,
  category: "",
  status: "pending",
  encounterId: f.encounterId,
  createdAt: f.recordedAt,
});

const diagnosisItem = (d: ToothDiagnosis, names: NameLookup): PlanItem => ({
  id: d.id,
  source: "diagnosis",
  kind: "diagnosis",
  phaseId: "",
  dentition: isPrimary(toothFrom(d.toothNumber)) ? "primary" : "permanent",
  tooth: toothFrom(d.toothNumber),
  surfaces: surfacesFrom(d.surfaces),
  optionId: d.diagnosisId ?? "",
  label:
    d.customDiagnosis ??
    (d.diagnosisId ? names.diagnoses.get(d.diagnosisId) : undefined) ??
    "Diagnosis",
  category: "",
  status: "pending",
  encounterId: d.encounterId,
  createdAt: d.recordedAt,
});

/** The visit a plan item is read in: its id, and when it started. */
type VisitRef = { id: string; startedAt: string | null };

/**
 * Finished during this visit. The API doesn't record who finished an item when, so work
 * planned today and finished, or planned earlier and last changed (to done) since this
 * visit began, is what counts.
 */
const finishedIn = (i: ApiPlanItem, visit: VisitRef) =>
  i.status === "completed" &&
  (i.encounterId === visit.id || (visit.startedAt !== null && i.updatedAt >= visit.startedAt));

const planItem = (i: ApiPlanItem, visit: VisitRef, names: NameLookup): PlanItem => {
  const done = i.status === "completed";
  const today = finishedIn(i, visit);
  const tooth = i.toothNumber === null ? null : toothFrom(i.toothNumber);
  // Items saved before scopes existed have no coveredTeeth; a tooth covers itself.
  const coveredTeeth = (i.coveredTeeth ?? []).map(toothFrom);
  const covered = coveredTeeth.length ? coveredTeeth : tooth === null ? [] : [tooth];
  const first = tooth ?? covered[0];
  return {
    id: i.id,
    source: "plan_item",
    // The API doesn't tell a planned treatment from a procedure done today, so work
    // finished during this visit is what counts as a procedure.
    kind: today ? "procedure" : "treatment",
    phaseId: String(i.phase),
    dentition: first === undefined ? undefined : isPrimary(first) ? "primary" : "permanent",
    tooth,
    scope: i.scope ?? (tooth === null ? "mouth" : "tooth"),
    region: i.region,
    coveredTeeth: covered,
    surfaces: surfacesFrom(i.surfaces),
    optionId: i.procedureId ?? "",
    label:
      i.customProcedureLabel ??
      (i.procedureId ? names.procedures.get(i.procedureId) : undefined) ??
      "Procedure",
    category: "",
    status: done ? "done" : "pending",
    price: i.agreedPrice,
    defaultPrice: i.defaultPrice,
    priceReason: i.priceOverrideReason,
    note: i.notes,
    doneThisVisit: today,
    encounterId: i.encounterId,
    createdAt: i.createdAt,
    completedAt: done ? i.updatedAt : undefined,
  };
};

/**
 * Plan items this visit shows: everything charted or finished during it, plus whatever
 * is still outstanding from earlier visits. Work finished at earlier visits lives in
 * the tooth's history instead.
 */
const isShown = (item: ApiPlanItem, visit: VisitRef) =>
  item.status !== "cancelled" &&
  (item.encounterId === visit.id || item.status !== "completed" || finishedIn(item, visit));

export function buildPlan(input: {
  appointmentId: string;
  encounter: Encounter;
  plan: ApiPlanDetail;
  findings: ToothFinding[];
  diagnoses: ToothDiagnosis[];
  names: NameLookup;
  local: LocalVisit;
}): TreatmentPlan {
  const { appointmentId, encounter, plan, findings, diagnoses, names, local } = input;

  const work = plan.items
    .filter((i) => isShown(i, encounter))
    .map((i) => planItem(i, encounter, names));

  const numbers = [
    ...new Set([1, ...local.phases, ...work.map((i) => Number(i.phaseId))]),
  ].sort((a, b) => a - b);

  const phases: Phase[] = numbers.map((n, index) => {
    const inPhase = work.filter((i) => i.phaseId === String(n));
    return {
      id: String(n),
      name: `Phase ${index + 1}`,
      completed: inPhase.length > 0 && inPhase.every((i) => i.status === "done"),
    };
  });

  const { activePhase, ...rest } = local;

  return {
    ...rest,
    appointmentId,
    patientId: encounter.patientId,
    encounterId: encounter.id,
    planId: plan.id,
    status: encounter.status === "completed" ? "completed" : "open",
    startedAt: encounter.startedAt,
    completedAt: encounter.completedAt ?? undefined,
    phases,
    activePhaseId: String(numbers.includes(activePhase) ? activePhase : numbers[0]),
    items: [
      ...findings.map(findingItem),
      ...diagnoses.map((d) => diagnosisItem(d, names)),
      ...work,
    ],
  };
}

/**
 * Finished work from earlier visits, across every plan the patient has had. The chart
 * draws it so a tooth treated before still reads as treated when a new visit opens.
 */
export function pastWork(
  items: ApiPlanItem[],
  encounterId: string,
  names: NameLookup,
): PlanItem[] {
  // Nothing here was finished today, so the visit's start doesn't come into it.
  const visit = { id: encounterId, startedAt: null };
  return items
    .filter(
      // Region work counts too: it marks every tooth it covers.
      (i) => i.status === "completed" && i.encounterId !== encounterId,
    )
    .map((i) => planItem(i, visit, names));
}

/** What was seen and diagnosed at one visit, as chart items. */
export const recordItems = (
  findings: ToothFinding[],
  diagnoses: ToothDiagnosis[],
  names: NameLookup,
): PlanItem[] => [...findings.map(findingItem), ...diagnoses.map((d) => diagnosisItem(d, names))];

/** The work planned or carried out at one visit, whatever has happened to it since (bar cancelling). */
export const visitWork = (items: ApiPlanItem[], encounterId: string, names: NameLookup) =>
  items
    .filter((i) => i.encounterId === encounterId && i.status !== "cancelled")
    .map((i) => planItem(i, { id: encounterId, startedAt: null }, names));

/** One line of a tooth's past, for the "Previous history" list. */
export type HistoryLine = {
  id: string;
  at: string;
  /** `chart` is a dental-chart record: a condition noted on the tooth. */
  kind: PlanItem["kind"] | "chart";
  done: boolean;
  label: string;
  /** The record's own status in words, e.g. "Planned" or "Existing". */
  status?: string;
  surfaces: SurfaceId[];
  /** The span it belongs to, e.g. "Bridge 14–16 (abutments 14, 16; pontic 15)". */
  note?: string;
  encounterId: string | null;
};

const text = (value: unknown) => (typeof value === "string" ? value : undefined);
const words = (value: string) =>
  value.charAt(0).toUpperCase() + value.slice(1).replace(/_/g, " ");

/** Everything recorded on a tooth, newest first. Cancelled work and corrected chart rows are left out. */
export function historyLines(entries: ToothHistoryEntry[], names: NameLookup): HistoryLine[] {
  const lines: HistoryLine[] = [];
  for (const { kind, at, detail } of entries) {
    const id = text(detail.id) ?? `${kind}-${at}`;
    const surfaces = surfacesFrom((detail.surfaces as ApiSurface[] | undefined) ?? []);
    const encounterId = text(detail.encounterId) ?? null;

    if (kind === "finding") {
      lines.push({ id, at, kind: "finding", done: false, label: text(detail.finding) ?? "Finding", surfaces, encounterId });
    } else if (kind === "diagnosis") {
      const label =
        text(detail.customDiagnosis) ??
        names.diagnoses.get(text(detail.diagnosisId) ?? "") ??
        "Diagnosis";
      lines.push({ id, at, kind: "diagnosis", done: false, label, surfaces, encounterId });
    } else if (kind === "treatment_plan_item") {
      if (detail.status === "cancelled") continue;
      const label =
        text(detail.customProcedureLabel) ??
        names.procedures.get(text(detail.procedureId) ?? "") ??
        "Procedure";
      const status = text(detail.status);
      lines.push({
        id,
        at,
        kind: "treatment",
        done: status === "completed",
        label,
        status: status ? words(status) : undefined,
        surfaces,
        note: text(detail.notes),
        encounterId,
      });
    } else if (kind === "chart_entry") {
      // A corrected row is kept for the record, but its replacement is what's true now.
      if (text(detail.supersededBy)) continue;
      const surface = text(detail.surface);
      const status = text(detail.status);
      lines.push({
        id,
        at,
        kind: "chart",
        done: status === "completed",
        label: words(text(detail.condition) ?? "Chart record"),
        status: status ? words(status) : undefined,
        surfaces: surface && surface !== "whole" ? [surface as SurfaceId] : [],
        encounterId,
      });
    }
  }
  return lines.sort((a, b) => b.at.localeCompare(a.at));
}

/** One tooth, split the way the doctor reads it: what happened before, and this visit. */
export type ToothContext = {
  previous: {
    /** Work finished at an earlier visit. */
    completed: HistoryLine[];
    /** Work planned at an earlier visit and not done yet; it can be carried out now. */
    outstanding: HistoryLine[];
    findings: HistoryLine[];
    diagnoses: HistoryLine[];
    chart: HistoryLine[];
  };
  /** Recorded during this visit, oldest first so it reads in the order it was charted. */
  current: PlanItem[];
};

export function toothContext(
  tooth: number,
  history: HistoryLine[],
  plan: Pick<TreatmentPlan, "encounterId" | "items">,
): ToothContext {
  const earlier = history.filter((l) => l.encounterId !== plan.encounterId);
  const current = plan.items
    .filter((i) => i.tooth === tooth && i.encounterId === plan.encounterId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return {
    previous: {
      completed: earlier.filter((l) => l.kind === "treatment" && l.done),
      outstanding: earlier.filter((l) => l.kind === "treatment" && !l.done),
      findings: earlier.filter((l) => l.kind === "finding"),
      diagnoses: earlier.filter((l) => l.kind === "diagnosis"),
      chart: earlier.filter((l) => l.kind === "chart"),
    },
    current,
  };
}

// --- Work as the doctor bills it ---------------------------------------------------------------

/**
 * One line of work: a single item, or every tooth of a span (same treatment, same note)
 * read as one. Work on a region has no tooth and is always one item.
 */
export type WorkRow = {
  id: string;
  label: string;
  /** Where it was done: "Tooth 16 · M O", "Bridge 14–16 (…)", "Upper arch". */
  where: string;
  items: PlanItem[];
};

const whereOf = (item: PlanItem) =>
  item.note
    ? item.note
    : item.tooth === null
      ? coverageLabel(item) || "Whole mouth"
      : `Tooth ${toothLabel(item.tooth)}${
          item.surfaces.length ? ` · ${item.surfaces.map((s) => SURFACE_LETTER[s]).join(" ")}` : ""
        }`;

export function workRows(items: PlanItem[]): WorkRow[] {
  const rows = new Map<string, WorkRow>();
  for (const item of items) {
    // Only a span's teeth share a note; per-tooth work stays one row per tooth.
    const key = item.note && item.tooth !== null ? `${item.label}|${item.note}|${item.status}` : item.id;
    const row = rows.get(key);
    if (row) row.items.push(item);
    else rows.set(key, { id: item.id, label: item.label, where: whereOf(item), items: [item] });
  }
  return [...rows.values()];
}

/**
 * Region work saved together — two quadrants picked at once, say — as one group: the
 * same work, the same kind of coverage, at the same visit, added moments apart. Each
 * quadrant is still its own item (and charge); they just read as one.
 */
export function workGroups(items: PlanItem[]): PlanItem[][] {
  const SAME_SAVE_MS = 15_000;
  const groups: PlanItem[][] = [];
  for (const item of [...items].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const group = groups.find((g) => {
      const last = g[g.length - 1];
      return (
        last.scope === item.scope &&
        last.label === item.label &&
        last.status === item.status &&
        last.encounterId === item.encounterId &&
        Math.abs(Date.parse(item.createdAt) - Date.parse(last.createdAt)) < SAME_SAVE_MS
      );
    });
    if (group) group.push(item);
    else groups.push([item]);
  }
  return groups;
}

/** Work on no single tooth (a quadrant, an arch, the whole mouth). */
export const isMouthWork = (item: PlanItem) => item.source === "plan_item" && item.tooth === null;
