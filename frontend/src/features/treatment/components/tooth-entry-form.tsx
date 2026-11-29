import { useEffect, useId, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Info } from "lucide-react";
import { toast } from "sonner";

import { CatalogField } from "@/features/treatment/components/catalog-field";
import {
  GroupCaption,
  InsetGroup,
} from "@/features/treatment/components/inset-group";
import { TeethGrid } from "@/features/treatment/components/teeth-grid";
import type { Draft } from "@/features/treatment/components/odontogram-canvas";
import type { PlanActions } from "@/features/treatment/hooks/use-plan";
import { DONE_COLOR, KIND_META, type Option } from "@/features/treatment/lib/catalog";
import {
  bitingSurfaceOf,
  surfaceLabel,
  type SurfaceId,
} from "@/features/treatment/lib/dentition";
import {
  coverageLabel,
  joinList,
  overlappingWork,
  saveTarget,
  selectedTeeth,
  selectionLabel,
  type Selection,
} from "@/features/treatment/lib/scope";
import type { PlanItem } from "@/features/treatment/lib/types";
import { toothLabel } from "@/features/treatment/lib/dentition";
import {
  defaultPricing,
  describeProgress,
  emptyEntry,
  newProgress,
  planTeeth,
  planWork,
  unitOf,
  type Pricing,
  type ToothEntry,
  type WorkStep,
} from "@/features/treatment/lib/work";
import { formatMoney } from "@/features/patients/lib/format";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/utils/cn";

interface Props {
  /** What the entry is for: one tooth, several, a region or the whole mouth. */
  selection: Selection;
  /** New treatments go into this phase of the plan. */
  phaseId: string;
  actions: PlanActions;
  /** Teeth drawn as missing: a bridge's pontics. */
  ghosts: Set<number>;
  /** The visit's work so far, to warn before charging a tooth twice for the same procedure. */
  items: PlanItem[];
  /** Shows what's being recorded on the chart before it's saved. One tooth only. */
  onDraft: (draft: Draft | null) => void;
  /** Where the Save bar goes: pinned under the panel's scroller, always in reach. */
  footer: HTMLElement | null;
  /** Shown beside Save in the bar, e.g. the Complete visit button. */
  trailing?: React.ReactNode;
  /** Called once everything picked is saved, e.g. to go back to the visit's records. */
  onSaved?: () => void;
}

const STEPS = [
  { kind: "finding", question: "What do you see?" },
  { kind: "diagnosis", question: "What's the diagnosis?" },
  { kind: "treatment", question: "What treatment is needed?" },
] as const;

type Step = (typeof STEPS)[number]["kind"];

const EMPTY: Record<Step, Option | null> = {
  finding: null,
  diagnosis: null,
  treatment: null,
};

/**
 * This visit's entry for the selection: what's wrong, the diagnosis, and the treatment,
 * saved together. Each part is optional — a finding alone is a valid record. Prices
 * aren't asked for here; they're settled when the visit is completed.
 */
export function ToothEntryForm({
  selection,
  phaseId,
  actions,
  ghosts,
  items,
  onDraft,
  footer,
  trailing,
  onSaved,
}: Props) {
  const formId = useId();
  const [surfaces, setSurfaces] = useState<SurfaceId[]>([]);
  const [picked, setPicked] = useState<Record<Step, Option | null>>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Teeth scope: each tooth's own finding, diagnosis and treatment.
  const [entries, setEntries] = useState<Record<number, ToothEntry>>({});
  // What earlier attempts saved, so a retry sends only the rest. The save fills it in as it goes.
  const [progress, setProgress] = useState(newProgress);
  // One price for the whole selection, or a price per tooth. Null follows the catalog.
  const [pricingChoice, setPricingChoice] = useState<Pricing | null>(null);

  const single = selection.scope === "tooth";
  // Several hand-picked teeth can each have something different, so they get a grid.
  const grid = selection.scope === "teeth";
  const teeth = selectedTeeth(selection);
  const tooth = single ? (teeth[0] ?? null) : null;
  const treatment = picked.treatment;

  const plan = useMemo(
    () =>
      grid
        ? planTeeth({ selection, entries, ghosts, pricing: pricingChoice ?? undefined })
        : planWork({ selection, surfaces, ...picked, ghosts, pricing: pricingChoice ?? undefined }),
    [grid, selection, entries, surfaces, picked, ghosts, pricingChoice],
  );
  // Only what hasn't been saved by an earlier attempt is still to go.
  const remaining = plan.steps.filter((s) => !progress.done.has(s.key));

  // The treatment work being saved, and whether it spans several teeth (so the doctor
  // can choose one price for them all, or a price per tooth).
  const work = plan.steps.filter((s) => s.kind === "procedure" || s.kind === "treatment");
  const workTeeth = new Set(work.flatMap((s) => s.covers));
  const canChoosePricing = !single && workTeeth.size > 1;
  const pricing: Pricing =
    pricingChoice ??
    (grid
      ? work.some((s) => s.scope !== "tooth")
        ? "one"
        : "per_tooth"
      : defaultPricing(treatment, selection.scope));

  // The fee each item will start at: the catalog's, times the teeth when the catalog
  // prices it per tooth (the server suggests the same). Unknown without a catalog fee.
  const suggested = work.map((s) => {
    const fee = s.option.defaultPrice;
    if (fee == null) return null;
    const perTooth = unitOf(s.option) === "tooth" || unitOf(s.option) === "span";
    return perTooth ? fee * s.covers.length : fee;
  });
  const suggestedTotal = suggested.every((v) => v !== null)
    ? suggested.reduce((sum: number, v) => sum + (v ?? 0), 0)
    : null;

  // Same procedure already charged on any of these teeth (e.g. part of a quadrant).
  const overlaps = work.flatMap((s) =>
    overlappingWork(items, s.option, s.covers).map((existing) => ({ step: s, existing })),
  );
  const overlapText = overlaps.length
    ? (() => {
        const { step, existing } = overlaps[0];
        const where = coverageLabel(existing) || (existing.tooth !== null ? `tooth ${toothLabel(existing.tooth)}` : "");
        const shared = (existing.coveredTeeth ?? []).filter((t) => step.covers.includes(t));
        const teethText = joinList(shared.map(toothLabel));
        return `${step.option.label} is already charged on ${shared.length === 1 ? "tooth" : "teeth"} ${teethText}${
          where && existing.scope !== "tooth" ? `, as part of the ${where.toLowerCase()}` : ""
        }. Saving charges ${shared.length === 1 ? "it" : "them"} again.`;
      })()
    : null;

  // The chart previews the most significant thing being recorded, on the surfaces picked.
  const lead: Step | null = treatment
    ? "treatment"
    : picked.diagnosis
      ? "diagnosis"
      : picked.finding
        ? "finding"
        : null;
  // A treatment is carried out today, so it previews in the colour of finished work.
  const color =
    lead === "treatment" ? DONE_COLOR : lead ? KIND_META[lead].color : null;
  const surfaceKey = surfaces.join(",");
  useEffect(() => {
    // Picked surfaces show on the chart straight away, outlined; a pick colours them in
    // instead, and the outline goes.
    onDraft(
      tooth !== null && (color || surfaces.length)
        ? {
            tooth,
            color,
            surfaces: surfaces.length ? surfaces : ["whole"],
            outline: color ? [] : surfaces,
          }
        : null,
    );
    // surfaceKey stands in for the array, which is rebuilt on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tooth, color, surfaceKey, onDraft]);
  useEffect(() => () => onDraft(null), [onDraft]);

  const choose = (step: Step, option: Option | null) => {
    setPicked((p) => ({ ...p, [step]: option }));
    setError(null);
    // A different treatment starts from its own catalog default again.
    if (step === "treatment") setPricingChoice(null);
    // A new pick is a new record, even where an earlier attempt saved the old one.
    for (const key of [...progress.done]) {
      if (key.startsWith(`${step}:`)) progress.done.delete(key);
    }
  };

  const toggleSurface = (surface: SurfaceId) =>
    setSurfaces((s) =>
      s.includes(surface) ? s.filter((x) => x !== surface) : [...s, surface],
    );

  const count = grid
    ? plan.steps.length
    : [picked.finding, picked.diagnosis, treatment].filter(Boolean).length;
  const valid = count > 0 && teeth.length > 0 && remaining.length > 0;

  const changeEntry = (t: number, patch: Partial<ToothEntry>) => {
    setError(null);
    setEntries((all) => ({
      ...all,
      [t]: { ...(all[t] ?? emptyEntry()), ...patch },
    }));
  };
  const changeAll = (patch: Partial<ToothEntry>) => {
    setError(null);
    setEntries((all) => {
      const next = { ...all };
      for (const t of teeth)
        next[t] = { ...(all[t] ?? emptyEntry()), ...patch };
      return next;
    });
  };

  const save = async () => {
    if (!valid || saving) return;
    setSaving(true);
    setError(null);
    const result = await actions.recordWork(plan.steps, phaseId, progress);
    setSaving(false);

    const kindOf = (s: WorkStep) =>
      s.kind === "procedure" ? "treatment" : s.kind;
    if (grid) {
      // Each tooth's cells clear once everything they asked for is saved.
      const saved = (t: number, kind: Step) => {
        const steps = plan.steps.filter(
          (s) => kindOf(s) === kind && s.covers.includes(t),
        );
        return steps.length > 0 && steps.every((s) => progress.done.has(s.key));
      };
      setEntries((all) => {
        const next = { ...all };
        for (const t of teeth) {
          const e = all[t];
          if (!e) continue;
          next[t] = {
            finding: saved(t, "finding") ? null : e.finding,
            diagnosis: saved(t, "diagnosis") ? null : e.diagnosis,
            treatment: saved(t, "treatment") ? null : e.treatment,
          };
        }
        return next;
      });
    }

    // Clear each part once all of it is saved; keep the rest, so a retry sends only that.
    const finished = (step: Step) =>
      plan.steps
        .filter((s) => kindOf(s) === step)
        .every((s) => progress.done.has(s.key));
    setPicked((p) => ({
      finding: p.finding && finished("finding") ? null : p.finding,
      diagnosis: p.diagnosis && finished("diagnosis") ? null : p.diagnosis,
      treatment: p.treatment && finished("treatment") ? null : p.treatment,
    }));

    if (result.error) {
      setError(
        describeProgress(plan.steps, result.saved, result.failed, result.error),
      );
      return;
    }
    setProgress(newProgress());
    setSurfaces([]);
    toast.success(`Saved to ${saveTarget(selection)}`);
    onSaved?.();
  };

  const summary =
    teeth.length === 0
      ? selection.scope === "teeth"
        ? "Tap teeth on the chart to select them."
        : "Choose where the work goes."
      : count === 0
        ? "Pick a finding, diagnosis or treatment."
        : single
          ? `${count} ${count === 1 ? "record" : "records"} · ${
              surfaces.length && tooth !== null
                ? surfaces.map((s) => surfaceLabel(s, tooth)).join(", ")
                : "Whole tooth"
            }`
          : `${remaining.length} ${remaining.length === 1 ? "record" : "records"} · ${selectionLabel(selection)}`;

  const bar = (
    // Everything on one line: the visit's actions, then Save.
    <div className="flex flex-col gap-2">
      <p className="truncate text-xs leading-snug text-contrast-medium">
        {summary}
      </p>
      <div className="flex items-center gap-2">
        {trailing}
        <Button
          type="submit"
          form={formId}
          size="lg"
          disabled={!valid || saving}
          title={`Save to ${saveTarget(selection)}`}
          className="ml-auto min-w-0 shrink rounded-lg px-5 transition-[background-color,transform,opacity] duration-100 ease-apple active:scale-[0.97]"
        >
          {saving ? <Spinner className="text-white" /> : null}
          <span className="truncate">
            {saving
              ? "Saving…"
              : error
                ? "Retry"
                : "Save"}
          </span>
        </Button>
      </div>
    </div>
  );

  return (
    <form
      id={formId}
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      {/* Surfaces only mean something on one tooth. */}
      {single && tooth !== null ? (
        <div>
          <GroupCaption>Where on the tooth</GroupCaption>
          <div
            role="group"
            aria-label="Surfaces"
            className="flex flex-wrap gap-1.5 px-1"
          >
            <SurfaceChip
              active={surfaces.length === 0}
              onClick={() => setSurfaces([])}
            >
              Whole tooth
            </SurfaceChip>
            {(
              [
                "mesial",
                "distal",
                bitingSurfaceOf(tooth),
                "buccal",
                "lingual",
              ] as SurfaceId[]
            ).map((s) => (
              <SurfaceChip
                key={s}
                active={surfaces.includes(s)}
                onClick={() => toggleSurface(s)}
              >
                {surfaceLabel(s, tooth)}
              </SurfaceChip>
            ))}
          </div>
        </div>
      ) : null}

      {grid ? (
        teeth.length ? (
          <div>
            <GroupCaption>Record per tooth</GroupCaption>
            <TeethGrid
              teeth={[...teeth].sort((a, b) => a - b)}
              entries={entries}
              onChange={changeEntry}
              onChangeAll={changeAll}
              ghosts={ghosts}
              disabled={saving}
            />
            {plan.notice ? <Hint>{plan.notice}</Hint> : null}
          </div>
        ) : null
      ) : (
        <div>
          <GroupCaption>Record</GroupCaption>
          <InsetGroup>
            {STEPS.map(({ kind, question }, index) => (
              <li key={kind} className="relative">
                <CatalogField
                  kind={kind}
                  step={index + 1}
                  question={question}
                  value={picked[kind]}
                  onChange={(o) => choose(kind, o)}
                  disabled={saving}
                  scope={selection.scope}
                />
              </li>
            ))}
          </InsetGroup>
          {/* Findings and diagnoses need a tooth, so beyond one tooth they're kept per tooth. */}
          {!single &&
          (picked.finding || picked.diagnosis) &&
          teeth.length > 1 ? (
            <Hint>
              Findings and diagnoses are recorded on each of the {teeth.length}{" "}
              teeth.
            </Hint>
          ) : null}
        </div>
      )}

      {treatment && !grid && plan.notice ? <Hint>{plan.notice}</Hint> : null}

      {canChoosePricing && work.length > 0 ? (
        <PricingChoice
          value={pricing}
          onChange={(value) => {
            setPricingChoice(value);
            setError(null);
          }}
          target={grid ? "these teeth" : saveTarget(selection)}
          itemCount={work.length}
          suggestedTotal={suggestedTotal}
          disabled={saving}
        />
      ) : null}

      {overlapText ? (
        <Alert>
          <AlertDescription>{overlapText}</AlertDescription>
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {footer ? createPortal(bar, footer) : bar}
    </form>
  );
}

/**
 * One price for the whole selection (a quadrant charged once) or a price per tooth.
 * The catalog decides the starting choice; the fee itself is settled when the visit
 * is completed, starting from the suggestion shown here.
 */
function PricingChoice({
  value,
  onChange,
  target,
  itemCount,
  suggestedTotal,
  disabled,
}: {
  value: Pricing;
  onChange: (value: Pricing) => void;
  target: string;
  itemCount: number;
  suggestedTotal: number | null;
  disabled: boolean;
}) {
  const options: { value: Pricing; label: string }[] = [
    { value: "one", label: `One price for ${target}` },
    { value: "per_tooth", label: "Price per tooth" },
  ];
  return (
    <div>
      <GroupCaption>Charge as</GroupCaption>
      <div role="radiogroup" aria-label="Charge as" className="flex flex-wrap gap-1.5 px-1">
        {options.map((o) => (
          <SurfaceChip
            key={o.value}
            active={value === o.value}
            onClick={() => !disabled && onChange(o.value)}
            role="radio"
          >
            {o.label}
          </SurfaceChip>
        ))}
      </div>
      <Hint>
        {itemCount === 1 ? "1 charge" : `${itemCount} charges`}
        {suggestedTotal !== null ? ` · ${formatMoney(suggestedTotal)} suggested` : ""}. You can change the
        price when you complete the visit.
      </Hint>
    </div>
  );
}

function Hint({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex gap-1.5 px-3 pt-1.5 text-xs leading-snug text-contrast-medium">
      <Info aria-hidden className="mt-px size-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

function SurfaceChip({
  active,
  onClick,
  children,
  role,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  /** "radio" inside a radiogroup; a plain toggle button otherwise. */
  role?: "radio";
}) {
  return (
    <button
      type="button"
      role={role}
      {...(role === "radio" ? { "aria-checked": active } : { "aria-pressed": active })}
      onClick={onClick}
      className={cn(
        "h-8 rounded-full px-3.5 text-xs font-medium outline-none",
        "transition-[background-color,color,box-shadow,transform] duration-150 ease-apple active:scale-[0.94]",
        "focus-visible:ring-2 focus-visible:ring-primary/50",
        active
          ? "bg-primary text-white shadow-[0_0.0625rem_0.125rem_hsl(0_0%_0%/0.12)]"
          : "bg-contrast-higher/[0.06] text-contrast-high hover:bg-contrast-higher/[0.09]",
      )}
    >
      {children}
    </button>
  );
}
