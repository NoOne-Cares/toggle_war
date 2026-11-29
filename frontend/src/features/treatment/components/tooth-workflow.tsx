import { useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock3,
  FileText,
  ImageIcon,
  MousePointerClick,
  Plus,
  ScanEye,
  Stethoscope,
  Trash2,
  X,
} from "lucide-react";

import TeethIcon from "@/assets/icons/teeth-treatment-page.svg?react";
import { formatDate } from "@/features/patients/lib/format";
import {
  GroupCaption,
  InsetGroup,
  InsetRow,
  LoadingState,
  RowIcon,
} from "@/features/treatment/components/inset-group";
import type { Draft } from "@/features/treatment/components/odontogram-canvas";
import {
  PreviousVisits,
  ToothRow,
} from "@/features/treatment/components/previous-visits";
import { VitalsRow } from "@/features/treatment/components/visit-vitals";
import { readingsOf } from "@/features/treatment/lib/intake";
import type { EncounterVitals } from "@/features/treatment/api/treatment-api";
import { ToothEntryForm } from "@/features/treatment/components/tooth-entry-form";
import {
  PanelTabs,
  ScopeSelect,
  type PanelTab,
} from "@/features/treatment/components/work-scope";
import {
  useToothHistory,
  useToothReference,
  type PlanActions,
} from "@/features/treatment/hooks/use-plan";
import { useScrolled } from "@/features/treatment/hooks/use-scrolled";
import { DONE_COLOR, KIND_META } from "@/features/treatment/lib/catalog";
import {
  SURFACE_LETTER,
  toothLabel,
  toothName,
  type SurfaceId,
} from "@/features/treatment/lib/dentition";
import { surfaceSummary } from "@/features/treatment/lib/marks";
import {
  ARCH_LABEL,
  QUADRANTS,
  coverageLabel,
  joinList,
  quadrantName,
  selectedTeeth,
  selectionLabel,
  type Selection,
  type WorkScope,
} from "@/features/treatment/lib/scope";
import type { PlanItem, TreatmentPlan } from "@/features/treatment/lib/types";
import {
  isMouthWork,
  toothContext,
  workGroups,
  type HistoryLine,
} from "@/features/treatment/lib/visit";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/utils/cn";

interface Props {
  plan: TreatmentPlan;
  actions: PlanActions;
  selected: number | null;
  onSelectTooth: (tooth: number) => void;
  /** Opens region work saved together (e.g. two quadrants) in the Teeth tab. */
  onOpenWork: (items: PlanItem[]) => void;
  onClose: () => void;
  onDraft: (draft: Draft | null) => void;
  saving: boolean;
  readOnly: boolean;
  /** What new work applies to: the open tooth, or several teeth, a region, the whole mouth. */
  selection: Selection;
  onScope: (scope: WorkScope) => void;
  /** Leaves a wider scope for the single tooth again ("Done selecting"). */
  onExitScope: () => void;
  /** Teeth drawn as missing. */
  ghosts: Set<number>;
  /** Which of Records, Teeth and Images is showing. */
  tab: PanelTab;
  onTab: (tab: PanelTab) => void;
  /** After the Teeth tab saves: back to the visit's records. */
  onSaved: () => void;
  /** Opens the Complete visit sheet. Missing when the visit can't be completed from here. */
  onComplete?: () => void;
  /** Opens the lab order dialog. Missing for people who can't order lab work. */
  onAddLab?: () => void;
  /** Opens the vitals & medications dialog. Missing when the visit can't take them. */
  onAddVitals?: () => void;
  /** This visit's vitals, shown with its records. */
  vitals?: Partial<EncounterVitals> | null;
  /** The Images tab's content, given the pinned footer its Save goes in. */
  images: (footer: HTMLElement | null) => React.ReactNode;
}

const CHART_COLOR = "var(--color-contrast-medium)";

/** Each kind of record has one icon and one colour, everywhere in the panel. */
const KIND_ICON: Record<
  HistoryLine["kind"],
  { icon: React.ReactNode; color: string }
> = {
  finding: { icon: <ScanEye />, color: KIND_META.finding.color },
  diagnosis: { icon: <Stethoscope />, color: KIND_META.diagnosis.color },
  treatment: { icon: <Clock3 />, color: KIND_META.treatment.color },
  procedure: { icon: <CheckCircle2 />, color: DONE_COLOR },
  chart: { icon: <FileText />, color: CHART_COLOR },
};

const iconFor = (kind: HistoryLine["kind"], done: boolean) =>
  KIND_ICON[kind === "treatment" && done ? "procedure" : kind];

/**
 * The doctor's side of the chart, in three tabs:
 *  - Records: what this visit and earlier ones recorded, with Vitals, Lab and Complete
 *  - Teeth: pick a tooth, several, a quadrant, an arch or the mouth, and record on it
 *  - Images: X-rays and photos, saved on their own
 */
export function ToothWorkflow(props: Props) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 px-3 pt-3 pb-1 sm:px-4">
        <PanelTabs value={props.tab} onChange={props.onTab} />
      </div>
      <TabView {...props} />
    </div>
  );
}

function TabView(props: Props) {
  switch (props.tab) {
    case "records":
      return <RecordsView {...props} />;
    case "images":
      return <ImagesView {...props} />;
    case "teeth":
      if (props.readOnly) return <ReadOnlyTeeth />;
      if (props.selection.scope !== "tooth") return <WorkDetail {...props} />;
      return props.selected === null ? (
        <PickTooth {...props} />
      ) : (
        <ToothDetail key={props.selected} {...props} tooth={props.selected} />
      );
  }
}

/** Closes the visit: prices, payment and check-out, in a sheet of their own. */
function CompleteButton({
  onComplete,
  prominent,
}: {
  onComplete: () => void;
  prominent?: boolean;
}) {
  return (
    <Button
      type="button"
      variant={prominent ? "default" : "secondary"}
      size="lg"
      onClick={onComplete}
      aria-label="Complete visit"
      title="Complete visit"
      className={cn(
        "shrink-0 rounded-lg transition-[background-color,transform] duration-100 ease-apple active:scale-[0.97]",
        // Prominent is about colour, not width: it sizes to its label either way.
        prominent ? "px-5" : "px-3",
      )}
    >
      <CheckCircle2 /> Complete
    </Button>
  );
}

/** Orders lab work for this patient, in a dialog of its own. */
function LabButton({ onAddLab }: { onAddLab: () => void }) {
  return (
    <Button
      type="button"
      variant="secondary"
      size="lg"
      onClick={onAddLab}
      aria-label="Add lab items"
      title="Lab items"
      className="shrink-0 rounded-lg px-3 transition-[background-color,transform] duration-100 ease-apple active:scale-[0.97]"
    >
      <Plus /> Lab
    </Button>
  );
}

/** Vitals for this visit and the patient's medications and allergies, in a dialog of their own. */
function VitalsButton({ onAddVitals }: { onAddVitals: () => void }) {
  return (
    <Button
      type="button"
      variant="secondary"
      size="lg"
      onClick={onAddVitals}
      aria-label="Vitals and medications"
      title="Vitals & medications"
      className="shrink-0 rounded-lg px-3 transition-[background-color,transform] duration-100 ease-apple active:scale-[0.97]"
    >
      <Plus /> Vitals
    </Button>
  );
}

/** The panel's pinned footer: a translucent bar the list scrolls under. */
const FOOTER =
  "material shrink-0 px-3 py-3 shadow-[0_-0.0625rem_0_var(--color-border)] [--material-base:var(--color-bg-light)] sm:px-4";

/** A scroller with floating chrome: a translucent header, and optionally a pinned footer. */
function Pane({
  header,
  footer,
  children,
  className,
}: {
  header: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const { scrolled, onScroll } = useScrolled();
  return (
    <div className={cn("relative flex min-h-0 flex-1 flex-col", className)}>
      <div
        onScroll={onScroll}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        {/* Content runs under the header; its edge only appears once something is beneath it. */}
        <header
          className={cn(
            "material sticky top-0 z-10 [--material-base:var(--color-bg-light)]",
            "shadow-[0_0.0625rem_0_transparent] transition-shadow duration-200 ease-apple",
            scrolled && "shadow-[0_0.0625rem_0_var(--color-border)]",
          )}
        >
          {header}
        </header>
        <div className="space-y-6 px-3 pt-3 pb-6 sm:px-4">{children}</div>
      </div>
      {footer}
    </div>
  );
}

// --- No tooth selected ------------------------------------------------------------------------

const byTooth = (items: PlanItem[]) => {
  const map = new Map<number, PlanItem[]>();
  for (const item of items) {
    if (item.tooth === null) continue;
    map.set(item.tooth, [...(map.get(item.tooth) ?? []), item]);
  }
  return [...map].sort(([a], [b]) => a - b);
};

function RecordsView({
  plan,
  actions,
  onSelectTooth,
  onOpenWork,
  saving,
  readOnly,
  onComplete,
  onAddLab,
  onAddVitals,
  vitals,
}: Props) {
  const today = plan.items.filter((i) => i.encounterId === plan.encounterId);
  // Work on a quadrant, an arch or the whole mouth, from this visit or still planned.
  const mouth = plan.items.filter(isMouthWork);
  const doneCount = plan.items.filter((i) => i.doneThisVisit).length;
  const plannedToday = today.filter(
    (i) => i.source === "plan_item" && i.status !== "done",
  ).length;
  // Work planned at an earlier visit that hasn't been carried out yet.
  const carried = plan.items.filter(
    (i) =>
      i.source === "plan_item" &&
      i.encounterId !== plan.encounterId &&
      i.status !== "done",
  );
  const done = plan.status === "completed";

  return (
    <Pane
      className="animate-in fade-in-0 duration-300"
      footer={
        onComplete || onAddLab || onAddVitals ? (
          <div className={cn(FOOTER, "flex flex-col gap-2")}>
            <p className="text-xs text-contrast-medium">
              {doneCount} done today
              {plannedToday ? ` · ${plannedToday} planned today` : ""}
              {carried.length ? ` · ${carried.length} planned at earlier visits` : ""}
            </p>
            {/* Vitals and lab items at one end, Complete visit at the other. */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                {onAddVitals ? <VitalsButton onAddVitals={onAddVitals} /> : null}
                {onAddLab ? <LabButton onAddLab={onAddLab} /> : null}
              </div>
              {onComplete ? <CompleteButton onComplete={onComplete} prominent /> : null}
            </div>
          </div>
        ) : null
      }
      header={
        <div className="flex items-center gap-3 px-4 py-3">
          {/* Same header as the other views; whose chart it is sits on the chart. */}
          <span
            aria-hidden
            className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"
          >
            <ClipboardList className="size-5" />
          </span>
          <p className="min-w-0 flex-1 truncate text-base leading-tight font-semibold tracking-[-0.01em]">
            Records
          </p>
          {saving ? <Spinner /> : null}
          <p
            className={cn(
              "flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
              done
                ? "text-contrast-medium"
                : "text-success-dark dark:text-success",
            )}
          >
            <span
              aria-hidden
              className={cn(
                "size-1.5 rounded-full",
                done ? "bg-contrast-low" : "bg-success",
              )}
            />
            {done ? "Visit completed" : "Visit in progress"}
          </p>
        </div>
      }
    >
      {mouth.length ? (
        <section aria-label="Groups, quadrants, arches and whole mouth">
          <GroupCaption trailing={<Count n={mouth.length} />}>
            Groups and regions
          </GroupCaption>
          {/* One box per save: two quadrants picked together read as one. */}
          <div className="space-y-2">
            {workGroups(mouth).map((items) => (
              <WorkGroupCard
                key={items[0].id}
                items={items}
                actions={actions}
                readOnly={readOnly}
                encounterId={plan.encounterId}
                onOpen={() => onOpenWork(items)}
              />
            ))}
          </div>
        </section>
      ) : null}

      <TodayList
        groups={byTooth(today)}
        actions={actions}
        readOnly={readOnly}
        onSelectTooth={onSelectTooth}
        vitals={
          readingsOf(vitals).length > 0 ? (
            <InsetGroup>
              <VitalsRow vitals={vitals} onEdit={onAddVitals} />
            </InsetGroup>
          ) : null
        }
      />
      <PreviousVisits
        patientId={plan.patientId}
        encounterId={plan.encounterId}
        onSelectTooth={onSelectTooth}
      />
      {carried.length ? (
        <ToothList
          title="Planned at earlier visits"
          groups={byTooth(carried)}
          onSelectTooth={onSelectTooth}
        />
      ) : null}
    </Pane>
  );
}

/** The Images tab: the patient's X-rays and photos, to add and save, and to look back on. */
function ImagesView({ images, readOnly }: Props) {
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);
  return (
    <Pane
      footer={readOnly ? null : <div ref={setFooter} className={FOOTER} />}
      className="animate-in fade-in-0 duration-300"
      header={
        <div className="flex items-center gap-3 px-4 py-3">
          <span
            aria-hidden
            className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"
          >
            <ImageIcon className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-base leading-tight font-semibold tracking-[-0.01em]">
              Images
            </p>
            <p className="truncate text-xs text-contrast-medium">X-rays and photos, by date</p>
          </div>
        </div>
      }
    >
      {images(footer)}
    </Pane>
  );
}

/**
 * Records' "This visit": a card per tooth, headed by the tooth (tap to open it), with
 * each of today's records under it.
 */
function TodayList({
  groups,
  actions,
  readOnly,
  onSelectTooth,
  vitals,
}: {
  groups: [number, PlanItem[]][];
  actions: PlanActions;
  readOnly: boolean;
  onSelectTooth: (tooth: number) => void;
  vitals: React.ReactNode;
}) {
  const count = groups.reduce((n, [, items]) => n + items.length, 0);
  return (
    <section aria-label="This visit">
      <GroupCaption trailing={count ? <Count n={count} /> : null}>This visit</GroupCaption>
      {groups.length === 0 && !vitals ? (
        <p className="px-3 text-sm text-contrast-medium">
          Nothing recorded yet. Use the Teeth tab to add to this visit.
        </p>
      ) : (
        <div className="space-y-2">
          {vitals}
          {groups.map(([tooth, items]) => (
            <InsetGroup key={tooth} aria-label={`Tooth ${toothLabel(tooth)}`}>
              <li className="relative">
                <button
                  type="button"
                  onClick={() => onSelectTooth(tooth)}
                  className="flex w-full items-center gap-3 px-3 py-2 text-left outline-none transition-[background-color] duration-100 ease-apple hover:bg-contrast-higher/[0.03] focus-visible:bg-contrast-higher/[0.05] active:bg-contrast-higher/[0.07]"
                >
                  <span className="grid h-7 min-w-7 shrink-0 place-items-center rounded-lg bg-contrast-higher/[0.07] px-1.5 text-xs font-semibold tabular-nums">
                    {toothLabel(tooth)}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">
                    Tooth {toothLabel(tooth)}
                  </span>
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-contrast-low" />
                </button>
              </li>
              {items.map((item) => (
                <CurrentRow
                  key={item.id}
                  item={item}
                  actions={actions}
                  readOnly={readOnly}
                />
              ))}
            </InsetGroup>
          ))}
        </div>
      )}
    </section>
  );
}

function ToothList({
  title,
  empty,
  groups,
  onSelectTooth,
  leading,
  hasLeading,
}: {
  title: string;
  empty?: string;
  groups: [number, PlanItem[]][];
  onSelectTooth: (tooth: number) => void;
  /** A row above the teeth, e.g. the visit's vitals. */
  leading?: React.ReactNode;
  hasLeading?: boolean;
}) {
  return (
    <section aria-label={title}>
      <GroupCaption>{title}</GroupCaption>
      {groups.length === 0 && !hasLeading ? (
        <p className="px-3 text-sm text-contrast-medium">{empty}</p>
      ) : (
        <InsetGroup>
          {hasLeading ? leading : null}
          {groups.map(([tooth, items]) => (
            <ToothRow
              key={tooth}
              tooth={tooth}
              items={items}
              onSelectTooth={onSelectTooth}
            />
          ))}
        </InsetGroup>
      )}
    </section>
  );
}

// --- One tooth --------------------------------------------------------------------------------

function ToothDetail({
  tooth,
  plan,
  actions,
  onClose,
  onDraft,
  saving,
  readOnly,
  selection,
  onScope,
  ghosts,
  onSaved,
}: Props & { tooth: number }) {
  const reference = useToothReference();
  const history = useToothHistory(plan.patientId, tooth);
  const { previous, current } = useMemo(
    () => toothContext(tooth, history.lines, plan),
    [tooth, history.lines, plan],
  );
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);
  const planned = new Set(plan.items.map((i) => i.id));
  const ref = reference.get(tooth);
  const earlierCount =
    previous.completed.length +
    previous.outstanding.length +
    previous.findings.length +
    previous.diagnoses.length +
    previous.chart.length;

  return (
    <Pane
      // A new tooth slides in from the side the list sits on.
      className="animate-in fade-in-0 slide-in-from-right-3 duration-300 [animation-timing-function:var(--ease-apple)]"
      header={
        <div className="flex items-center gap-3 px-4 py-3">
          <span className="grid h-11 min-w-11 place-items-center rounded-xl bg-primary px-2 text-lg font-semibold tracking-[-0.02em] tabular-nums text-bg">
            {toothLabel(tooth)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-base leading-tight font-semibold tracking-[-0.01em]">
              Tooth {toothLabel(tooth)}
            </p>
            <p className="mt-0.5 truncate text-xs text-contrast-medium">
              {ref ? `${ref.label} · ${toothName(tooth)}` : toothName(tooth)}
            </p>
          </div>
          {saving ? <Spinner /> : null}
          <Button
            variant="ghost"
            size="icon"
            className="size-8 rounded-full bg-contrast-higher/[0.06] transition-transform duration-100 ease-apple active:scale-90"
            aria-label="Close tooth"
            onClick={onClose}
          >
            <X className="size-4" />
          </Button>
        </div>
      }
      footer={<div ref={setFooter} className={FOOTER} />}
    >
      <ScopeSection value={selection.scope} onScope={onScope} />

      {/* What happened before today. Read-only, except that planned work can be carried out. */}
      <section aria-label="Previous history">
        <GroupCaption
          trailing={earlierCount ? <Count n={earlierCount} /> : null}
        >
          Previous history
        </GroupCaption>
        {history.isLoading ? (
          <LoadingState label="Loading history" />
        ) : earlierCount === 0 ? (
          <div className="flex items-center gap-3 rounded-xl bg-contrast-higher/[0.035] px-3 py-3">
            <RowIcon color={CHART_COLOR}>
              <ClipboardList />
            </RowIcon>
            <p className="text-sm text-contrast-medium">
              No earlier records. This is the first time this tooth is charted.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <HistoryGroup
              title="Completed treatments"
              lines={previous.completed}
            />
            <HistoryGroup
              title="Planned, not done yet"
              lines={previous.outstanding}
              action={(line) =>
                planned.has(line.id) && !readOnly ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="h-7 shrink-0 rounded-full px-2.5 text-xs active:scale-95"
                    onClick={() => actions.toggleItemDone(line.id)}
                  >
                    <Check /> Done today
                  </Button>
                ) : null
              }
            />
            <HistoryGroup title="Diagnoses" lines={previous.diagnoses} />
            <HistoryGroup title="Findings" lines={previous.findings} />
            <HistoryGroup title="Chart records" lines={previous.chart} />
          </div>
        )}
      </section>

      {/* Today's records on this tooth. */}
      <section aria-label="This visit">
        <GroupCaption
          trailing={current.length ? <Count n={current.length} /> : null}
        >
          This visit
        </GroupCaption>
        {current.length === 0 ? (
          <p className="px-3 text-sm text-contrast-medium">
            Nothing recorded on this tooth yet.
          </p>
        ) : (
          <InsetGroup>
            {current.map((item) => (
              <CurrentRow
                key={item.id}
                item={item}
                actions={actions}
                readOnly={readOnly}
              />
            ))}
          </InsetGroup>
        )}
      </section>

      <section aria-label="Add to this visit">
        <GroupCaption>Add to this visit</GroupCaption>
        <ToothEntryForm
          selection={selection}
          phaseId={plan.activePhaseId}
          actions={actions}
          ghosts={ghosts}
          items={plan.items}
          onDraft={onDraft}
          footer={footer}
          onSaved={onSaved}
        />
      </section>
    </Pane>
  );
}

/** The Teeth tab starts here: what the work is for. Teeth, quadrants and arches are then picked on the chart. */
function ScopeSection({
  value,
  onScope,
}: {
  value: WorkScope;
  onScope: (scope: WorkScope) => void;
}) {
  return (
    <section aria-label="Record for">
      <GroupCaption>Record for</GroupCaption>
      <ScopeSelect value={value} onChange={onScope} />
    </section>
  );
}

/** The Teeth tab's footer before anything is open: just Save, not yet available. */
const IdleSave = () => (
  <div className={FOOTER}>
    <div className="flex flex-col gap-2">
      <p className="truncate text-xs leading-snug text-contrast-medium">
        Tap a tooth on the chart to open it.
      </p>
      <Button type="button" size="lg" disabled className="ml-auto rounded-lg px-5">
        Save
      </Button>
    </div>
  </div>
);

/** The Teeth tab with one-tooth scope and no tooth open yet: the chart is where to tap. */
function PickTooth({ selection, onScope, saving }: Props) {
  return (
    <Pane
      className="animate-in fade-in-0 duration-300"
      header={
        <div className="flex items-center gap-3 px-4 py-3">
          <TeethIcon className="size-11 shrink-0" aria-hidden />
          <p className="min-w-0 flex-1 truncate text-base leading-tight font-semibold tracking-[-0.01em]">
            No tooth selected
          </p>
          {saving ? <Spinner /> : null}
        </div>
      }
      footer={<IdleSave />}
    >
      <ScopeSection value={selection.scope} onScope={onScope} />
      <div className="flex flex-col items-center gap-2 rounded-xl bg-contrast-higher/[0.035] px-4 py-8 text-center">
        <RowIcon color={CHART_COLOR}>
          <MousePointerClick />
        </RowIcon>
        <p className="text-sm font-medium">Tap a tooth on the chart</p>
        <p className="max-w-[18rem] text-xs text-contrast-medium">
          Or choose Teeth, Quadrant or Full mouth above to record work on more than one
          tooth at once.
        </p>
      </div>
    </Pane>
  );
}

/** The Teeth tab on a completed visit, for someone who can't add to it. */
function ReadOnlyTeeth() {
  return (
    <Pane
      header={
        <div className="flex items-center gap-3 px-4 py-3">
          <TeethIcon className="size-11 shrink-0" aria-hidden />
          <p className="min-w-0 flex-1 truncate text-base leading-tight font-semibold tracking-[-0.01em]">
            Teeth
          </p>
        </div>
      }
    >
      <p className="rounded-xl bg-contrast-higher/[0.035] px-3 py-2.5 text-sm text-contrast-medium">
        This visit is completed. Only a dentist or admin can add to it.
      </p>
    </Pane>
  );
}

const surfaceText = (surfaces: SurfaceId[]) =>
  surfaces.length
    ? surfaces.map((s) => SURFACE_LETTER[s]).join(" ")
    : "Whole tooth";

/** Past records of one kind. Long lists show the latest few and fold the rest away. */
function HistoryGroup({
  title,
  lines,
  action,
}: {
  title: string;
  lines: HistoryLine[];
  action?: (line: HistoryLine) => React.ReactNode;
}) {
  const [all, setAll] = useState(false);
  if (lines.length === 0) return null;
  const LIMIT = 3;
  const shown = all ? lines : lines.slice(0, LIMIT);
  return (
    <div>
      <p className="px-3 pb-1 text-xs font-medium text-contrast-medium">
        {title}
      </p>
      <InsetGroup>
        {shown.map((line) => {
          const { icon, color } = iconFor(line.kind, line.done);
          return (
            <InsetRow
              key={`${line.kind}-${line.id}`}
              icon={<RowIcon color={color}>{icon}</RowIcon>}
              title={line.label}
              detail={[
                formatDate(line.at),
                // A tooth in a bridge or splint reads as part of it.
                line.note ?? surfaceText(line.surfaces),
                line.kind === "chart" ? line.status : null,
              ]
                .filter(Boolean)
                .join(" · ")}
              trailing={action?.(line)}
            />
          );
        })}
        {lines.length > LIMIT ? (
          <li className="relative">
            <button
              type="button"
              onClick={() => setAll((v) => !v)}
              className="w-full px-3 py-2.5 pl-13 text-left text-sm text-primary outline-none transition-[background-color] duration-100 ease-apple hover:bg-contrast-higher/[0.03] active:bg-contrast-higher/[0.07]"
            >
              {all ? "Show less" : `Show ${lines.length - LIMIT} more`}
            </button>
          </li>
        ) : null}
      </InsetGroup>
    </div>
  );
}

function CurrentRow({
  item,
  actions,
  readOnly,
}: {
  item: PlanItem;
  actions: PlanActions;
  readOnly: boolean;
}) {
  const work = item.source === "plan_item";
  const done = work && item.status === "done";
  const { icon, color } = iconFor(
    work ? "treatment" : item.kind === "finding" ? "finding" : "diagnosis",
    done,
  );
  const kindLabel = work
    ? done
      ? "Done today"
      : // Only an earlier visit's plan can still be open; today's work is done as it's saved.
        "Planned earlier"
    : KIND_META[item.kind].label;
  return (
    <InsetRow
      icon={<RowIcon color={color}>{icon}</RowIcon>}
      title={item.label}
      detail={[
        kindLabel,
        // Charged once for what it covers: "Upper right quadrant", "Teeth 14, 15, 16".
        // A bridge's note says more (abutments, pontics), so it wins when present.
        item.tooth === null
          ? (item.note ?? (coverageLabel(item) || "Whole mouth"))
          : (item.note ?? surfaceSummary(item)),
      ]
        .filter(Boolean)
        .join(" · ")}
      // Findings and diagnoses are a permanent record; only work can be removed, and
      // work planned at an earlier visit can be carried out today.
      trailing={
        work && !readOnly ? (
          <div className="flex shrink-0 items-center gap-0.5">
            {done ? null : (
              <Button
                variant="ghost"
                size="icon"
                className="size-8 rounded-full active:scale-90"
                aria-label="Mark as done"
                title="Mark as done"
                onClick={() => actions.toggleItemDone(item.id)}
              >
                <Check className="size-4" />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="size-8 rounded-full text-contrast-medium hover:text-error active:scale-90"
              aria-label="Remove treatment"
              title="Remove treatment"
              onClick={() => actions.removeItem(item.id)}
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
        ) : null
      }
    />
  );
}

/** What a group covers, in words: "Upper left and upper right quadrants", "Full mouth". */
function groupLabel(items: PlanItem[]): string {
  const first = items[0];
  const regions = [...new Set(items.map((i) => i.region).filter((r): r is string => Boolean(r)))];
  switch (first.scope) {
    case "quadrant": {
      const ids = QUADRANTS.map((q) => q.id).filter((id) => regions.includes(id));
      const names = ids.map((id, n) => (n === 0 ? quadrantName(id) : quadrantName(id).toLowerCase()));
      return `${joinList(names)} ${ids.length === 1 ? "quadrant" : "quadrants"}`;
    }
    case "arch":
      return regions.length === 2 ? "Both arches" : ARCH_LABEL[regions[0] === "lower" ? "lower" : "upper"];
    default:
      return items.length === 1 ? coverageLabel(first) || "Whole mouth" : coverageLabel(first);
  }
}

/** The short badge on a group: "UL · UR", "Upper", "All", or how many teeth. */
function groupBadge(items: PlanItem[]): string {
  const first = items[0];
  const regions = [...new Set(items.map((i) => i.region).filter((r): r is string => Boolean(r)))];
  switch (first.scope) {
    case "quadrant":
      return QUADRANTS.map((q) => q.id).filter((id) => regions.includes(id)).join(" · ");
    case "arch":
      return regions.length === 2 ? "Both" : regions[0] === "lower" ? "Lower" : "Upper";
    case "teeth":
      return String(new Set(items.flatMap((i) => i.coveredTeeth ?? [])).size);
    default:
      return "All";
  }
}

/**
 * Region work saved together, in one box: what it covers on top (tap to open it in the
 * Teeth tab), then each item it was saved as, e.g. one per quadrant, each its own charge.
 */
function WorkGroupCard({
  items,
  actions,
  readOnly,
  encounterId,
  onOpen,
}: {
  items: PlanItem[];
  actions: PlanActions;
  readOnly: boolean;
  encounterId: string;
  onOpen: () => void;
}) {
  const first = items[0];
  const done = items.every((i) => i.status === "done");
  const { icon, color } = iconFor("treatment", done);
  const label = groupLabel(items);
  const when =
    first.encounterId === encounterId ? (done ? "Done today" : "Planned") : done ? "Done" : "Planned earlier";
  return (
    <InsetGroup aria-label={`${first.label}, ${label}`}>
      <li className="relative">
        <button
          type="button"
          onClick={onOpen}
          className="flex w-full items-center gap-3 px-3 py-2.5 text-left outline-none transition-[background-color] duration-100 ease-apple hover:bg-contrast-higher/[0.03] focus-visible:bg-contrast-higher/[0.05] active:bg-contrast-higher/[0.07]"
        >
          <RowIcon color={color}>{icon}</RowIcon>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm leading-snug font-medium text-contrast-higher">
              {first.label}
            </span>
            <span className="block truncate text-xs leading-snug text-contrast-medium">
              {when} · {label}
            </span>
          </span>
          <span className="shrink-0 rounded-lg bg-contrast-higher/[0.07] px-1.5 py-0.5 text-2xs font-semibold tabular-nums">
            {groupBadge(items)}
          </span>
          <ChevronRight aria-hidden className="size-4 shrink-0 text-contrast-low" />
        </button>
      </li>
      {/* More than one item: each is its own charge, so each can be removed on its own. */}
      {items.length > 1
        ? items.map((item) => (
            <CurrentRow key={item.id} item={item} actions={actions} readOnly={readOnly} />
          ))
        : null}
    </InsetGroup>
  );
}

const Count = ({ n }: { n: number }) => (
  <span className="rounded-full bg-contrast-higher/[0.07] px-1.5 text-2xs font-medium tabular-nums text-contrast-medium">
    {n}
  </span>
);

// --- Several teeth, a quadrant, an arch, the whole mouth -----------------------------------------

function WorkDetail({
  plan,
  actions,
  onDraft,
  saving,
  selection,
  onScope,
  onExitScope,
  ghosts,
  onSaved,
}: Props) {
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);
  // Region work from this visit that lies within the selection, e.g. the two quadrants opened from Records.
  const within = new Set(selectedTeeth(selection));
  const current = plan.items.filter(
    (i) =>
      isMouthWork(i) &&
      i.encounterId === plan.encounterId &&
      (i.coveredTeeth ?? []).length > 0 &&
      (i.coveredTeeth ?? []).every((t) => within.has(t)),
  );

  return (
    <Pane
      className="animate-in fade-in-0 slide-in-from-right-3 duration-300 [animation-timing-function:var(--ease-apple)]"
      header={
        <div className="flex items-center gap-3 px-4 py-3">
          <span className="grid shrink-0 place-items-center rounded-md">
            <TeethIcon className="size-11" aria-hidden />
          </span>
          {/* What is selected; the chart itself says how to change it. */}
          <p className="min-w-0 flex-1 truncate text-base leading-tight font-semibold tracking-[-0.01em]">
            {selectionLabel(selection)}
          </p>
          {saving ? <Spinner /> : null}
          <Button
            variant="ghost"
            size="icon"
            className="size-8 rounded-full bg-contrast-higher/6 transition-transform duration-100 ease-apple active:scale-90"
            aria-label="Back to one tooth"
            title="Back to one tooth (Esc)"
            onClick={onExitScope}
          >
            <X className="size-4" />
          </Button>
        </div>
      }
      footer={<div ref={setFooter} className={FOOTER} />}
    >
      {/* Only the scope here: teeth, quadrants and arches are picked on the chart. */}
      <ScopeSection value={selection.scope} onScope={onScope} />
      {current.length ? (
        <section aria-label="This visit">
          <GroupCaption trailing={<Count n={current.length} />}>This visit</GroupCaption>
          <InsetGroup>
            {current.map((item) => (
              <CurrentRow key={item.id} item={item} actions={actions} readOnly={false} />
            ))}
          </InsetGroup>
        </section>
      ) : null}
      <section aria-label="Add to this visit">
        <GroupCaption>Add to this visit</GroupCaption>
        <ToothEntryForm
          selection={selection}
          phaseId={plan.activePhaseId}
          actions={actions}
          ghosts={ghosts}
          items={plan.items}
          onDraft={onDraft}
          footer={footer}
          onSaved={onSaved}
        />
      </section>
    </Pane>
  );
}
