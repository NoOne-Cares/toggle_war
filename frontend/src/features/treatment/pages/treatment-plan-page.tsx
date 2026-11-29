import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CalendarX2, ChevronLeft } from "lucide-react";
import { useDefaultLayout } from "react-resizable-panels";
import { toast } from "sonner";

import { ErrorState } from "@/features/appointments/components/error-state";
import {
  useDoctors,
  useTodayAppointments,
} from "@/features/appointments/hooks/use-appointments";
import { useCalendarEvents } from "@/features/appointments/hooks/use-calendar-events";
import { parseApiError } from "@/features/appointments/lib/api-error";
import { browserTimeZone } from "@/features/appointments/lib/timezone";
import { useOrganization } from "@/features/organization/hooks/use-organization";
import { ToolbarSlot } from "@/features/dashboard/components/toolbar";
import { patientsApi } from "@/features/patients/api/patients-api";
import { objectEntries } from "@/features/patients/lib/format";
import { ChartHud } from "@/features/treatment/components/chart-hud";
import { LabOrderDialog } from "@/features/labs/components/lab-order-dialog";
import { CompleteVisitDialog } from "@/features/treatment/components/complete-visit-dialog";
import { DentitionSwitch } from "@/features/treatment/components/dentition-switch";
import {
  MAX_ZOOM,
  MIN_ZOOM,
  OdontogramCanvas,
  type Draft,
} from "@/features/treatment/components/odontogram-canvas";
import { ToothWorkflow } from "@/features/treatment/components/tooth-workflow";
import { WorkflowDrawer } from "@/features/treatment/components/workflow-drawer";
import type { PanelTab } from "@/features/treatment/components/work-scope";
import { IntakeDialog } from "@/features/treatment/components/intake-dialog";
import { ImagesTab, type ImageHome } from "@/features/treatment/components/images-tab";
import { useHeldImages } from "@/features/treatment/hooks/use-images";
import { toothLabel } from "@/features/treatment/lib/dentition";
import { useVisitVitals } from "@/features/treatment/hooks/use-intake";
import { usePastWork, useVisit } from "@/features/treatment/hooks/use-plan";
import { jawOf, type Dentition, type Jaw, type SurfaceId } from "@/features/treatment/lib/dentition";
import { ghostTeeth, layerMarks, marksByTooth } from "@/features/treatment/lib/marks";
import {
  QUADRANTS,
  coverageLabel,
  quadrantIdOf,
  selectedTeeth,
  type QuadrantId,
  type Selection,
  type WorkScope,
} from "@/features/treatment/lib/scope";
import { isMouthWork } from "@/features/treatment/lib/visit";
import type { PlanItem } from "@/features/treatment/lib/types";
import { useAppSelector } from "@/store/hooks";

import { ActivityIndicator } from "@/components/ui/activity-indicator";
import { Button } from "@/components/ui/button";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { useIsBelowLg } from "@/hooks/use-mobile";
import { cn } from "@/utils/cn";

export default function TreatmentPlanPage() {
  const { appointmentId = "" } = useParams();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const listPath = pathname.split("/").slice(0, 3).join("/");
  // The Labs page lives next to this one, for the roles that have it.
  const base = pathname.split("/").slice(0, 2).join("/");
  const labsPath = base === "/admin" || base === "/dentist" ? `${base}/labs` : null;

  // --- The visit: who, when, and which dentist -----------------------------------
  const organization = useOrganization();
  const zone = organization.data?.timezone ?? browserTimeZone();
  const today = useTodayAppointments();
  const doctors = useDoctors();
  const { events, patientOf } = useCalendarEvents(today.data, doctors.data, zone);
  const event = events.find((e) => e.id === appointmentId);
  // Today's list only resolves names for recent patients; the chart asks for its own patient.
  const record = useQuery({
    queryKey: ["patients", "detail", event?.patientId],
    queryFn: () => patientsApi.get(event!.patientId),
    enabled: Boolean(event?.patientId),
    staleTime: 5 * 60_000,
  });
  const patient = record.data ?? (event ? patientOf(event.patientId) : undefined);
  const patientName = patient ? `${patient.firstName} ${patient.lastName}`.trim() : undefined;

  // Opening the chart starts (or reopens) this appointment's encounter, which is also
  // what moves the appointment into the consultation. A returning patient's earlier
  // encounters are untouched: today's records go under this one.
  const visit = useVisit({
    appointmentId,
    patientId: event?.patientId,
    doctorId: event?.doctorId,
    startable: event?.status === "checked_in" || event?.status === "in_consultation",
  });
  const { plan, actions } = visit;
  const past = usePastWork(event?.patientId, plan?.encounterId);
  // This visit's vitals, shown with its records.
  const vitals = useVisitVitals(plan?.patientId ?? "", plan?.encounterId ?? "");

  // A finished visit stays editable for the dentists and the clinic's admins.
  const roles = useAppSelector((s) => s.auth.user?.roles ?? []);
  const canEdit = roles.some((r) => ["Org Admin", "Clinic Admin", "Doctor"].includes(r));
  const readOnly = plan?.status === "completed" && !canEdit;
  // Lab work is ordered by a dentist, or by an Org Admin on a dentist's behalf.
  const canOrderLab = roles.includes("Doctor") || roles.includes("Org Admin");

  useEffect(() => {
    if (plan && patient) {
      actions.seedFromPatient(patient.allergies ?? [], patient.medications ?? []);
    }
  }, [plan, patient, actions]);

  // --- The chart ---------------------------------------------------------------------------
  const [selected, setSelected] = useState<number | null>(null);
  const [focus, setFocus] = useState<SurfaceId | null>(null);
  const [zoom, setZoom] = useState(MIN_ZOOM);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [completing, setCompleting] = useState(false);
  const [orderingLab, setOrderingLab] = useState(false);
  const [addingVitals, setAddingVitals] = useState(false);
  // The panel's tabs: Records (the visit so far), Teeth (adding to it), Images.
  const [tab, setTab] = useState<PanelTab>("records");
  // Images picked before this visit has a treatment wait here, and go to the first one
  // recorded (the API keeps every image with a treatment).
  const firstHome =
    plan?.items
      .filter((i) => i.source === "plan_item")
      .sort(
        (a, b) =>
          Number(b.encounterId === plan.encounterId) - Number(a.encounterId === plan.encounterId) ||
          b.createdAt.localeCompare(a.createdAt),
      )[0]?.id ?? null;
  const heldImages = useHeldImages(plan?.patientId ?? "", firstHome);
  const dentition: Dentition = plan?.dentition ?? "permanent";

  // --- What new work applies to --------------------------------------------------------------
  // One tooth is the chart's usual way: tap to open it. The wider scopes pick on the
  // chart instead: a tap toggles a tooth, or the quadrant or arch it sits in.
  const [scope, setScope] = useState<WorkScope>("tooth");
  const [picked, setPicked] = useState<number[]>([]);
  const [quadrants, setQuadrants] = useState<QuadrantId[]>([]);
  const [arches, setArches] = useState<Jaw[]>([]);
  const selection = useMemo<Selection>(
    () => ({
      scope,
      dentition,
      teeth: scope === "tooth" ? (selected === null ? [] : [selected]) : picked,
      quadrants,
      arches,
    }),
    [scope, dentition, selected, picked, quadrants, arches],
  );
  // Picking, and the open tooth, belong to the Teeth tab; the other tabs show the chart as it is.
  const adding = tab === "teeth";
  const lit = useMemo(
    () => new Set(!adding || scope === "tooth" ? [] : selectedTeeth(selection)),
    [adding, scope, selection],
  );

  // Desktop (lg and up): the chart and the panel share the width, and the doctor's split is remembered.
  const stacked = useIsBelowLg();
  const split = useDefaultLayout({
    id: SPLIT_ID,
    storage: splitStorage,
    onlySaveAfterUserInteractions: true,
  });

  const zoomBy = useCallback(
    (factor: number) => setZoom((z) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z * factor))),
    [],
  );

  /** Opens a tooth in the Teeth tab, from the chart or from a row in Records. */
  const selectTooth = (fdi: number) => {
    setTab("teeth");
    setZoom(MIN_ZOOM);
    setSelected(fdi);
    setFocus(null);
  };

  const closeTooth = () => {
    setZoom(MIN_ZOOM);
    setSelected(null);
    setFocus(null);
  };

  const changeScope = (next: WorkScope) => {
    if (next === scope) return;
    // Whatever is chosen now seeds the next scope, so switching never starts from nothing.
    const current = scope === "tooth" ? (selected === null ? [] : [selected]) : selectedTeeth(selection);
    setZoom(MIN_ZOOM);
    setFocus(null);
    setScope(next);
    if (next === "tooth") {
      setPicked([]);
      // Back to one tooth: if exactly one was picked, it opens.
      setSelected(current.length === 1 ? current[0] : null);
      return;
    }
    setSelected(null);
    if (scope === "tooth") setPicked(current);
    if (next === "quadrant" && quadrants.length === 0) {
      const touched = new Set(current.map(quadrantIdOf));
      setQuadrants(QUADRANTS.map((q) => q.id).filter((id) => touched.has(id)));
    }
    if (next === "arch" && arches.length === 0) {
      const touched = new Set(current.map(jawOf));
      setArches((["upper", "lower"] as const).filter((j) => touched.has(j)));
    }
  };
  const exitScope = () => changeScope("tooth");

  /** Opens region work saved together in the Teeth tab, with exactly what it covers picked. */
  const openWork = (items: PlanItem[]) => {
    const first = items[0];
    if (!first) return;
    const covered = [...new Set(items.flatMap((i) => i.coveredTeeth ?? []))];
    const regions = new Set(items.map((i) => i.region));
    setTab("teeth");
    setZoom(MIN_ZOOM);
    setFocus(null);
    setSelected(null);
    setPicked(covered);
    switch (first.scope) {
      case "quadrant":
        setScope("quadrant");
        setQuadrants(QUADRANTS.map((q) => q.id).filter((id) => regions.has(id)));
        return;
      case "arch":
        setScope("arch");
        setArches((["upper", "lower"] as const).filter((j) => regions.has(j)));
        return;
      case "teeth":
        setScope("teeth");
        return;
      default:
        setScope("mouth");
    }
  };

  /** Once the Teeth tab saves: picks clear, and the visit's records show what was added. */
  const afterSave = () => {
    closeTooth();
    setPicked([]);
    setQuadrants([]);
    setArches([]);
    setTab("records");
  };

  const toggle = <T,>(list: T[], value: T) =>
    list.includes(value) ? list.filter((x) => x !== value) : [...list, value];

  /**
   * A tap on the chart: opens the tooth, or while picking, toggles what it stands for.
   * From Records or Images it goes to the Teeth tab first, since that's where work is added.
   */
  const tapTooth = (fdi: number) => {
    if (!adding) setTab("teeth");
    switch (scope) {
      case "tooth":
        return selectTooth(fdi);
      case "teeth":
        return setPicked((p) => toggle(p, fdi));
      case "quadrant": {
        const next = toggle(quadrants, quadrantIdOf(fdi));
        return setQuadrants(QUADRANTS.map((q) => q.id).filter((id) => next.includes(id)));
      }
      case "arch":
        return setArches((a) => (["upper", "lower"] as const).filter((j) => toggle(a, jawOf(fdi)).includes(j)));
      case "mouth":
        return;
    }
  };

  // Each dentition keeps its own scope and picks: what's chosen on the permanent chart
  // is set aside on the way to the primary one, and is there again on the way back.
  const stashed = useRef<
    Partial<Record<Dentition, { scope: WorkScope; picked: number[]; quadrants: QuadrantId[]; arches: Jaw[] }>>
  >({});
  const changeDentition = (next: Dentition) => {
    if (next === dentition) return;
    stashed.current[dentition] = { scope, picked, quadrants, arches };
    const restored = stashed.current[next];
    actions.setDentition(next);
    setScope(restored?.scope ?? "tooth");
    setPicked(restored?.picked ?? []);
    setQuadrants(restored?.quadrants ?? []);
    setArches(restored?.arches ?? []);
    closeTooth();
  };

  // Back (and Esc) steps out one level: picking to one tooth, a tooth to none, the Teeth
  // or Images tab to Records. Only the Back button goes on, from Records to the queue.
  const stepBack = () => {
    if (adding && scope !== "tooth") return exitScope();
    if (adding && selected !== null) return closeTooth();
    if (tab !== "records") return setTab("records");
    return undefined;
  };
  const close = useRef(stepBack);
  useEffect(() => {
    close.current = stepBack;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !(e.target as HTMLElement | null)?.closest("[role=dialog]")) {
        close.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Today's records and outstanding work, over everything finished at earlier visits.
  const marks = useMemo(
    () => layerMarks(marksByTooth(past, dentition), marksByTooth(plan?.items ?? [], dentition)),
    [past, plan?.items, dentition],
  );
  const ghosts = useMemo(
    () => ghostTeeth([...past, ...(plan?.items ?? [])], dentition),
    [past, plan?.items, dentition],
  );
  const regionWork = useMemo(() => (plan?.items ?? []).filter(isMouthWork), [plan?.items]);

  // --- Loading and missing states ----------------------------------------------------------
  if (visit.error && !plan) {
    return (
      <ErrorState
        failure={parseApiError(visit.error, "Couldn't open this visit")}
        onRetry={visit.retry}
      />
    );
  }
  // Without today's queue there is no telling whether this appointment is in it.
  if (today.isError && !event) {
    return (
      <ErrorState
        failure={parseApiError(today.error, "Couldn't load today's queue")}
        onRetry={() => today.refetch()}
      />
    );
  }
  if (today.isLoading || (event && !visit.missing && (visit.isLoading || !plan))) {
    return (
      <div className="grid flex-1 place-items-center" aria-busy="true">
        <ActivityIndicator className="size-6" label="Opening chart" />
      </div>
    );
  }
  if (!event || !plan) {
    // In today's queue, but no encounter yet and none can start until check-in.
    const notCheckedIn = Boolean(event && visit.missing);
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
        <CalendarX2 className="size-8 text-contrast-medium" strokeWidth={1.5} />
        <div>
          <p className="font-semibold">
            {notCheckedIn
              ? `${event?.patient} hasn't been checked in yet`
              : "This appointment isn't in today's queue"}
          </p>
          <p className="text-sm text-contrast-medium">
            {notCheckedIn
              ? "The chart opens once the front desk checks them in."
              : "Go back and choose a checked-in patient."}
          </p>
        </div>
        <Button variant="secondary" onClick={() => navigate(listPath)}>
          Today's appointments
        </Button>
      </div>
    );
  }

  // "28M": age, then the first letter of the recorded sex. Either can be missing.
  const patientDetail =
    [patient?.age ?? "", patient?.gender?.charAt(0).toUpperCase() ?? ""].join("") || undefined;
  // The address has no fixed shape in the API; its parts read as one line.
  const patientAddress =
    objectEntries(record.data?.address)
      .map((e) => e.value)
      .join(", ") || undefined;

  // Whose chart this is, in the toolbar: "Asha Rao, 28F" over the address.
  // Shown once the record is in, never as a placeholder.
  const patientHeader = patientName ? (
    <ToolbarSlot>
      <div className="flex min-w-0 flex-col justify-center px-1 leading-tight animate-in fade-in-0 duration-200">
        <p className="truncate text-sm">
          <span className="font-semibold tracking-[-0.01em]">{patientName}</span>
          {patientDetail ? (
            <span className="tabular-nums text-contrast-medium">, {patientDetail}</span>
          ) : null}
        </p>
        {patientAddress ? (
          <p className="truncate text-xs text-contrast-medium" title={patientAddress}>
            {patientAddress}
          </p>
        ) : null}
      </div>
    </ToolbarSlot>
  ) : null;

  const chart = (
    <section
      aria-label="Odontogram"
      className="group-panel relative h-full min-h-0 min-w-0 overflow-hidden"
      style={{
        backgroundImage:
          "radial-gradient(120% 100% at 50% 30%, var(--color-bg-light), var(--color-bg-dark))",
      }}
    >
      <OdontogramCanvas
        className="absolute inset-0"
        dentition={dentition}
        selected={adding ? selected : null}
        onSelect={tapTooth}
        marks={marks}
        ghosts={ghosts}
        picking={adding && scope !== "tooth"}
        picked={lit}
        draft={adding ? draft : null}
        focusSurface={focus}
        zoom={zoom}
        onZoomBy={zoomBy}
      />
      {/* Back and the dentition switch float over the chart, above the HUD, so the chart spans the full height. */}
      <div className="absolute top-2 left-2 z-10 flex items-center gap-2 md:top-3 md:left-3">
        <Button
          variant="outline"
          size="icon"
          className="size-9 shrink-0 rounded-xl bg-bg-light/80 backdrop-blur-md"
          // One level up: from picking or a tooth back to the whole mouth, from there to the cards.
          aria-label={
            tab === "records"
              ? "Back to today's appointments"
              : adding && scope !== "tooth"
                ? "Back to one tooth"
                : adding && selected !== null
                  ? "Back to all teeth"
                  : "Back to records"
          }
          title={
            tab === "records"
              ? "Today's appointments"
              : adding && scope !== "tooth"
                ? "One tooth"
                : adding && selected !== null
                  ? "All teeth"
                  : "Records"
          }
          onClick={() => (tab === "records" ? navigate(listPath) : stepBack())}
        >
          <ChevronLeft className="size-5" strokeWidth={2} />
        </Button>
        <DentitionSwitch value={dentition} onChange={changeDentition} />
      </div>
      <ChartHud
        selected={adding ? selected : null}
        focus={focus}
        onFocus={setFocus}
        regionWork={regionWork}
        picking={
          !adding || scope === "tooth"
            ? null
            : {
                hint: PICK_HINT[scope](lit.size),
                onDone: exitScope,
              }
        }
      />
    </section>
  );

  // The API files every image under a treatment. Uploads offer the plan's treatments,
  // this visit's newest first, then those planned at earlier visits.
  const imageHomes: ImageHome[] = plan.items
    .filter((i) => i.source === "plan_item")
    .sort(
      (a, b) =>
        Number(b.encounterId === plan.encounterId) - Number(a.encounterId === plan.encounterId) ||
        b.createdAt.localeCompare(a.createdAt),
    )
    .map((i) => ({
      id: i.id,
      label: [
        i.tooth !== null ? toothLabel(i.tooth) : i.note || coverageLabel(i) || "Whole mouth",
        i.label,
        i.encounterId === plan.encounterId ? null : "earlier visit",
      ]
        .filter(Boolean)
        .join(" · "),
    }));

  const workflow = (
    <aside
      aria-label="Clinical workflow"
      className={cn(
        "relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden",
        // In the drawer, the drawer is the panel.
        !stacked && "group-panel dark:bg-bg-light",
      )}
    >
      <ToothWorkflow
        plan={plan}
        actions={actions}
        selected={selected}
        onSelectTooth={selectTooth}
        onOpenWork={openWork}
        onClose={closeTooth}
        onDraft={setDraft}
        saving={visit.saving}
        readOnly={readOnly}
        selection={selection}
        onScope={changeScope}
        onExitScope={exitScope}
        tab={tab}
        onTab={setTab}
        onSaved={afterSave}
        ghosts={ghosts}
        onComplete={plan.status === "open" && !readOnly ? () => setCompleting(true) : undefined}
        onAddLab={canOrderLab && !readOnly ? () => setOrderingLab(true) : undefined}
        onAddVitals={readOnly ? undefined : () => setAddingVitals(true)}
        vitals={vitals.data}
        images={(footer) => (
          <ImagesTab
            patientId={plan.patientId}
            homes={imageHomes}
            held={heldImages.held}
            onHold={heldImages.hold}
            onRemoveHeld={heldImages.remove}
            readOnly={readOnly}
            footer={footer}
          />
        )}
      />
      <IntakeDialog
        open={addingVitals}
        onOpenChange={setAddingVitals}
        target={{ appointmentId, patientId: plan.patientId, doctorId: event.doctorId }}
        patientName={patientName ?? event.patient}
        subtitle={[
          patient?.age != null ? `${patient.age} y` : null,
          patient?.gender ? patient.gender[0].toUpperCase() + patient.gender.slice(1) : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      />
      {/* Its own dialog, placed with the lab as soon as it's saved; the visit carries on. */}
      <LabOrderDialog
        open={orderingLab}
        onOpenChange={setOrderingLab}
        patientId={plan.patientId}
        patientName={patientName ?? event.patient}
        doctorId={event.doctorId}
        dentition={dentition}
        treatments={plan.items.filter((i) => i.source === "plan_item" && i.encounterId === plan.encounterId)}
        earliest={tomorrowIn(zone)}
        submit
        onCreated={(created) => {
          setOrderingLab(false);
          toast.success(`${created.labItem?.name ?? "Lab work"} ordered`, {
            description: created.caseNumber,
            // Admins and dentists can follow it on the Labs page.
            ...(labsPath
              ? { action: { label: "View", onClick: () => navigate(`${labsPath}?case=${created.id}`) } }
              : {}),
          });
        }}
      />
      <CompleteVisitDialog
        open={completing}
        onOpenChange={setCompleting}
        plan={plan}
        actions={actions}
        patientName={patientName ?? event.patient}
        appointmentDone={event.status === "completed"}
        followUp={
          patient
            ? {
                doctorId: event.doctorId,
                doctorName: event.doctor,
                patient: {
                  firstName: patient.firstName,
                  lastName: patient.lastName,
                  phone: patient.phone,
                },
                earliest: tomorrowIn(zone),
              }
            : undefined
        }
        onCompleted={() => {
          setCompleting(false);
          toast.success(`${patientName ?? event.patient}'s visit is complete`);
          navigate(listPath);
        }}
      />
    </aside>
  );

  const frame =
    "h-[calc(100dvh-var(--toolbar-height)-1rem)] min-h-[26rem] animate-in fade-in-0 duration-300 sm:min-h-[32rem] lg:min-h-[36rem]";

  // Below lg there's no width to share: the chart takes the frame, the panel is a drawer under it.
  if (stacked) {
    return (
      <>
        {patientHeader}
        <WorkflowDrawer
          className={frame}
          data-appointment={appointmentId}
          chart={chart}
          raise={adding && (selected !== null || scope !== "tooth")}
        >
          {workflow}
        </WorkflowDrawer>
      </>
    );
  }

  // The group sizes itself to 100% of its parent, so the height lives on a wrapper.
  return (
    <div className={frame} data-appointment={appointmentId}>
      {patientHeader}
      <ResizablePanelGroup
        id={SPLIT_ID}
        orientation="horizontal"
        defaultLayout={split.defaultLayout}
        onLayoutChanged={split.onLayoutChanged}
      >
        <ResizablePanel id="chart" defaultSize="50" minSize="30" className={PANEL_ROOM}>
          {chart}
        </ResizablePanel>
        <SplitHandle />
        <ResizablePanel id="workflow" defaultSize="50" minSize="28" className={PANEL_ROOM}>
          {workflow}
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
}

const SPLIT_ID = "treatment-split";

/** Tomorrow's date (yyyy-MM-dd) in the clinic's timezone: the earliest a follow-up can be. */
const tomorrowIn = (timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(Date.now() + 86_400_000);

/** What a tap on the chart does while picking, shown over the chart. */
const PICK_HINT: Record<Exclude<WorkScope, "tooth">, (count: number) => string> = {
  teeth: (n) => (n ? `${n} selected · tap to add or remove` : "Tap teeth to select them"),
  quadrant: () => "Tap a tooth to pick its quadrant",
  arch: () => "Tap a tooth to pick its arch",
  mouth: () => "The whole mouth is selected",
};

/**
 * The panels clip their content, and each box draws its border as a shadow just outside
 * itself. A hairline of room keeps that border inside the clip (a pixel more below, for
 * the drop), or only the rounded corners would show.
 */
const PANEL_ROOM = "p-px pb-0.5";

/** Where the split is remembered. Storage can be blocked (private mode); the split then just resets. */
const splitStorage = {
  getItem: (key: string) => {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem: (key: string, value: string) => {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      /* storage unavailable */
    }
  },
};

/**
 * The gap between the chart and the panel is the handle: drag it to trade width
 * between them, double-click to go back to half and half. The grabber lengthens on
 * hover and while dragging, so it's clear what's being held.
 */
function SplitHandle() {
  return (
    <ResizableHandle
      aria-label="Resize the chart and the panel"
      className="group relative w-2 bg-transparent outline-none after:hidden focus-visible:ring-0"
    >
      <span
        aria-hidden
        // One colour in every state; only its length answers the pointer.
        className={cn(
          "h-10 w-1 rounded-full bg-contrast-higher/15",
          "transition-[height] duration-200 ease-apple",
          "group-hover:h-14 group-focus-visible:h-14",
          "group-data-[separator=hover]:h-14 group-data-[separator=active]:h-20",
        )}
      />
    </ResizableHandle>
  );
}
