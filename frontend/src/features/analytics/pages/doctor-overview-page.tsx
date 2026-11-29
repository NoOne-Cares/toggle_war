import { format, formatDistanceToNowStrict } from "date-fns";
import {
  CalendarClock,
  ChartNoAxesColumn,
  ClipboardList,
  Clock,
  FlaskConical,
  PackageCheck,
  PackageOpen,
  RotateCw,
  UserRoundCheck,
  Zap,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";

import { DentalCrownIcon, DentalScheduleIcon, DentistChairIcon } from "@/components/dental-icons";
import type { DoctorLabCase, DoctorOverview, DoctorOverviewAppointment } from "@/features/analytics/api/analytics-api";
import { Columns } from "@/features/analytics/components/charts";
import { LabCard, PlansCard, type LabQueue } from "@/features/analytics/components/overview-cards";
import {
  AttentionList,
  Card,
  Counts,
  DayTimeline,
  Kpi,
  KpiSkeleton,
  LateChip,
  LiveDot,
  TrendFigure,
  type Attention,
} from "@/features/analytics/components/overview-kit";
import { EmptyNote, LoadError, PanelSkeleton } from "@/features/analytics/components/widgets";
import { useMyOverview, useReport } from "@/features/analytics/hooks/use-analytics";
import { bucketLabel, bucketTitle, num, numShort, patientName, pct } from "@/features/analytics/lib/format";
import { ROW, clock, greeting, typeLabel, useLast30Days } from "@/features/analytics/lib/overview";
import { browserTimeZone, fromApi } from "@/features/appointments/lib/timezone";
import { Page } from "@/features/dashboard/components/page";
import { useOrganization } from "@/features/organization/hooks/use-organization";
import { warmTeethModel } from "@/features/treatment/lib/model-url";
import { parseDate } from "@/lib/time";
import { useAppSelector } from "@/store/hooks";

import { Button } from "@/components/ui/button";
import { cn } from "@/utils/cn";

const BASE = "/dentist";

/** An appointment opens on its chart, the same as from Today's Appointments. */
const chartPath = (a: { id: string }) => `${BASE}/current/${a.id}`;

const STILL_TO_COME = new Set(["requested", "confirmed", "rescheduled", "checked_in"]);

// ---- Today -------------------------------------------------------------------------

function TodayCard({ today, date }: { today: DoctorOverview["today"]; date: Date | undefined }) {
  const navigate = useNavigate();
  const organization = useOrganization();
  const zone = organization.data?.timezone ?? browserTimeZone();
  // The rest of the day after whoever is next, which the Now card already shows.
  const later = today.schedule.filter(
    (a) => STILL_TO_COME.has(a.status) && a.id !== today.current?.id && a.id !== today.next?.id,
  );

  return (
    <Card
      title="Your day"
      description={`${date ? format(date, "EEEE, d MMMM") : "Today"} · ${num(today.total)} booked`}
      icon={DentalScheduleIcon}
      detailed
      action={{ to: `${BASE}/appointments`, label: "Calendar" }}
      className="h-full"
    >
      <Counts
        items={[
          { label: "Seen", value: today.completed },
          { label: "Waiting", value: today.waiting, tone: "live" },
          { label: "Still to come", value: today.remaining },
          { label: "Overdue", value: today.overdue, tone: "warning" },
        ]}
      />
      <div className="mt-4 flex flex-1 flex-col border-t border-border pt-4">
        <div className="mb-3 flex items-center gap-2">
          <h3 className="text-xs font-semibold text-contrast-medium">Your chair</h3>
          <LateChip minutes={today.runningLateMinutes} />
        </div>
        <DayTimeline
          rows={[
            {
              id: "me",
              items: today.schedule.map((a) => ({
                id: a.id,
                start: fromApi(a.startsAt, zone),
                end: fromApi(a.endsAt, zone),
                status: a.status,
                title: patientName(a.patient),
                detail: typeLabel(a.appointmentType),
                onOpen: () => navigate(chartPath(a)),
              })),
            },
          ]}
          now={fromApi(new Date().toISOString(), zone)}
          empty={
            <span className="flex flex-col items-center gap-2">
              <DentistChairIcon className="size-8 text-contrast-low" />
              You have no appointments today.
            </span>
          }
        />
        {later.length ? (
          <div className="mt-4 border-t border-border pt-4">
            <p className="mb-1 text-xs font-semibold text-contrast-medium">Still to come</p>
            <ul className="-mx-2 grid sm:grid-cols-2">
              {later.slice(0, 6).map((a) => (
                <li key={a.id}>
                  <button type="button" onClick={() => navigate(chartPath(a))} className={ROW}>
                    <span className="w-20 shrink-0 whitespace-nowrap text-sm font-medium tabular-nums text-contrast-higher">
                      {clock(a.startsAt)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-contrast-higher">{patientName(a.patient)}</span>
                      <span className="block truncate text-xs text-contrast-medium">{typeLabel(a.appointmentType)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {later.length > 6 ? (
              <p className="mt-1 px-1 text-xs text-contrast-medium">and {later.length - 6} more later today</p>
            ) : null}
          </div>
        ) : null}
      </div>
    </Card>
  );
}

/** Who's in the chair, who's next and the rest of the day, each one tap from their chart. */
function NowCard({ today }: { today: DoctorOverview["today"] }) {
  const navigate = useNavigate();
  const { current, next } = today;

  return (
    <Card title="Now" description="Your chair, live" icon={Clock} action={{ to: `${BASE}/current`, label: "Queue" }} className="h-full">
      {current ? (
        <div className="rounded-xl bg-primary/[0.07] p-4">
          <p className="flex items-center gap-2 text-2xs font-semibold tracking-wide text-primary uppercase">
            <LiveDot />
            In the chair
          </p>
          <p className="mt-2 truncate text-lg font-semibold tracking-tight text-contrast-higher">{patientName(current.patient)}</p>
          <p className="truncate text-sm text-contrast-medium">
            {typeLabel(current.appointmentType)} · booked {clock(current.startsAt)}
          </p>
          <Button size="sm" className="mt-3" onPointerEnter={warmTeethModel} onClick={() => navigate(chartPath(current))}>
            Open chart
          </Button>
        </div>
      ) : (
        <div className="rounded-xl bg-contrast-higher/[0.035] p-4">
          <p className="text-2xs font-semibold tracking-wide text-contrast-medium uppercase">In the chair</p>
          <p className="mt-2 text-base font-medium text-contrast-higher">Your chair is free</p>
          <p className="text-sm text-contrast-medium">
            {today.waiting > 0
              ? `${today.waiting} ${today.waiting === 1 ? "patient is" : "patients are"} checked in and waiting.`
              : "Nobody is waiting right now."}
          </p>
        </div>
      )}

      <NextRow appointment={next} />

    </Card>
  );
}

function NextRow({ appointment }: { appointment: DoctorOverviewAppointment | null }) {
  const navigate = useNavigate();
  if (!appointment) {
    return <p className="mt-3 px-1 text-sm text-contrast-medium">Nobody else is booked after this.</p>;
  }
  const starts = new Date(appointment.startsAt);
  const when = starts > new Date() ? `in ${formatDistanceToNowStrict(starts)}` : `${formatDistanceToNowStrict(starts)} overdue`;
  return (
    <div className="mt-3">
      <p className="mb-1 px-1 text-xs font-semibold text-contrast-medium">Up next</p>
      <button type="button" onClick={() => navigate(chartPath(appointment))} className={cn(ROW, "-mx-1 w-[calc(100%+0.5rem)]")}>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-contrast-higher">{patientName(appointment.patient)}</span>
          <span className="block truncate text-xs text-contrast-medium">
            {typeLabel(appointment.appointmentType)} · {clock(appointment.startsAt)}
          </span>
        </span>
        <span className="shrink-0 text-xs font-medium text-contrast-medium tabular-nums">{when}</span>
      </button>
    </div>
  );
}

// ---- Last 30 days -------------------------------------------------------------------------

function TrendCard() {
  const filters = useLast30Days();
  const summary = useReport("summary", filters);
  const appts = useReport("appointments", filters);
  const m = summary.data?.metrics;
  const g = appts.data?.period.granularity ?? "day";
  const points = (appts.data?.series ?? []).map((r) => ({
    label: bucketLabel(r.bucket, g),
    title: bucketTitle(r.bucket, g),
    completed: Number(r.completed ?? 0),
  }));

  return (
    <Card
      title="Last 30 days"
      description="Your work, compared with the 30 days before"
      icon={ChartNoAxesColumn}
      className="h-full"
    >
      {summary.isError ? (
        <EmptyNote>Couldn't load the last 30 days.</EmptyNote>
      ) : (
        <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <TrendFigure label="Completed visits" value={m ? num(m.completedAppointments?.value) : "…"} metric={m?.completedAppointments} />
          <TrendFigure label="New patients" value={m ? num(m.newPatients?.value) : "…"} metric={m?.newPatients} />
          <TrendFigure label="Plan acceptance" value={m ? pct(m.planAcceptanceRate?.value) : "…"} metric={m?.planAcceptanceRate} />
          <TrendFigure label="No-show rate" value={m ? pct(m.noShowRate?.value) : "…"} metric={m?.noShowRate} goodWhen="down" />
        </dl>
      )}
      <div className="mt-4 border-t border-border pt-4">
        <p className="mb-2 text-xs font-medium text-contrast-medium">Completed visits per day</p>
        {appts.isPending ? (
          <div className="h-[200px] animate-pulse rounded-lg bg-contrast-higher/[0.04]" />
        ) : appts.isError ? (
          <EmptyNote>Couldn't load your visits.</EmptyNote>
        ) : (
          <Columns
            data={points}
            series={[{ key: "completed", label: "Completed visits", color: "var(--viz-1)", format: num }]}
            tick={numShort}
            height={200}
            empty="No completed visits in the last 30 days."
          />
        )}
      </div>
    </Card>
  );
}

// ---- Needs attention ----------------------------------------------------------------------

function attentionItems(data: DoctorOverview): Attention[] {
  const { today, lab, pipeline } = data;
  return [
    {
      key: "lab-overdue",
      icon: FlaskConical,
      count: lab.overdue.count,
      title: "Lab cases overdue",
      detail: "Past their expected return date",
      to: `${BASE}/labs`,
      severity: "critical",
    },
    {
      key: "lab-urgent",
      icon: Zap,
      count: lab.urgent.count,
      title: "Urgent lab cases",
      detail: "Marked urgent or same day",
      to: `${BASE}/labs`,
      severity: "critical",
    },
    {
      key: "overdue",
      icon: CalendarClock,
      count: today.overdue,
      title: "Appointments overdue",
      detail: "Start time passed, patient not seen",
      to: `${BASE}/current`,
      severity: "warning",
    },
    {
      key: "waiting",
      icon: UserRoundCheck,
      count: today.waiting,
      title: today.waiting === 1 ? "Patient waiting" : "Patients waiting",
      detail: "Checked in, ready for you",
      to: `${BASE}/current`,
      severity: "warning",
    },
    {
      key: "lab-ready",
      icon: PackageCheck,
      count: lab.readyForPickup.count,
      title: "Ready for pickup",
      detail: "Finished at the lab",
      to: `${BASE}/labs?status=ready`,
      severity: "info",
    },
    {
      key: "lab-fit",
      icon: PackageOpen,
      count: lab.awaitingDelivery.count,
      title: "Received, waiting to fit",
      detail: "Back from the lab",
      to: `${BASE}/labs?status=received`,
      severity: "info",
    },
    {
      key: "plans",
      icon: ClipboardList,
      count: pipeline.awaitingAcceptance.count,
      title: "Your plans awaiting a yes",
      detail: "Proposed to patients",
      to: `${BASE}/patients`,
      severity: "info",
    },
  ];
}

const labCase = (c: DoctorLabCase) => ({
  id: c.id,
  status: c.status,
  priority: c.priority,
  expectedReturnDate: c.expectedReturnDate,
  patient: c.patient,
  line: c.toothNumbers.length ? `${c.labItem.name} · Teeth ${c.toothNumbers.join(", ")}` : c.labItem.name,
});

function labQueues(lab: DoctorOverview["lab"]): LabQueue[] {
  return [
    { key: "overdue", label: "Overdue", alarm: true, to: `${BASE}/labs`, ...lab.overdue, cases: lab.overdue.cases.map(labCase) },
    { key: "withLab", label: "At lab", to: `${BASE}/labs`, ...lab.withLab, cases: lab.withLab.cases.map(labCase) },
    { key: "ready", label: "Ready", to: `${BASE}/labs?status=ready`, ...lab.readyForPickup, cases: lab.readyForPickup.cases.map(labCase) },
    { key: "fit", label: "To fit", to: `${BASE}/labs?status=received`, ...lab.awaitingDelivery, cases: lab.awaitingDelivery.cases.map(labCase) },
  ];
}

// ---- Page -------------------------------------------------------------------------------

function DoctorOverviewSkeleton() {
  return (
    <div className="flex flex-col gap-4 pb-6" aria-busy="true">
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <KpiSkeleton key={i} />
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <PanelSkeleton className="h-72 xl:col-span-2" rows={5} />
        <PanelSkeleton className="h-72" rows={6} />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <PanelSkeleton className="h-80 xl:col-span-2" rows={5} />
        <PanelSkeleton className="h-80" rows={5} />
      </div>
    </div>
  );
}

/**
 * A doctor's own day, laid out like the clinic overview so the two read as one product:
 * headline figures, the day as a timeline beside who's in the chair, the last 30 days
 * beside what's waiting on them, then their plans and lab cases. Only ever the signed-in
 * doctor's figures, and nothing from the clinic's or lab's books.
 */
export default function DoctorOverviewPage() {
  const user = useAppSelector((s) => s.auth.user);
  const { data, isPending, isError, error, refetch, isFetching } = useMyOverview();

  const date = data ? parseDate(data.date) : undefined;
  const updated = data ? format(new Date(data.generatedAt), "h:mm a") : null;

  return (
    <Page
      title={user?.firstName ? `${greeting()}, Dr. ${user.lastName || user.firstName}` : "Overview"}
      description={
        date
          ? `${format(date, "EEEE, d MMMM")}${updated ? ` · Live, updated ${updated}` : ""}`
          : format(new Date(), "EEEE, d MMMM")
      }
      actions={
        <>
          <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching} aria-label="Refresh">
            <RotateCw className={cn(isFetching && "animate-spin motion-reduce:animate-none")} />
            <span className="max-sm:hidden">Refresh</span>
          </Button>
          <Button size="sm" asChild>
            <Link to={`${BASE}/current`} onPointerEnter={warmTeethModel}>
              <CalendarClock />
              Today's appointments
            </Link>
          </Button>
        </>
      }
    >
      {isPending ? (
        <DoctorOverviewSkeleton />
      ) : isError ? (
        <LoadError error={error} onRetry={() => refetch()} what="your overview" />
      ) : (
        <div className="flex flex-col gap-4 pb-6">
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            <Kpi
              label="Your patients today"
              value={num(data.today.total)}
              icon={DentalScheduleIcon}
              detailed
              to={`${BASE}/current`}
              footer={
                <>
                  {num(data.today.remaining)} still to come
                  {data.today.overdue > 0 ? (
                    <span className="font-medium text-warning-darker dark:text-warning"> · {data.today.overdue} overdue</span>
                  ) : null}
                </>
              }
            />
            <Kpi
              label="Waiting room"
              value={num(data.today.waiting)}
              icon={UserRoundCheck}
              to={`${BASE}/current`}
              footer="Checked in, ready for you"
            />
            <Kpi
              label="Seen this month"
              value={num(data.thisMonth.completedAppointments)}
              icon={DentistChairIcon}
              detailed
              footer={`${num(data.thisMonth.newPatients)} new ${data.thisMonth.newPatients === 1 ? "patient" : "patients"} · ${num(data.thisMonth.noShows)} no-shows`}
            />
            <Kpi
              label="Open lab cases"
              value={num(data.lab.open)}
              icon={DentalCrownIcon}
              detailed
              to={`${BASE}/labs`}
              footer={
                data.lab.overdue.count > 0 ? (
                  <span className="font-medium text-error-dark dark:text-error-light">{num(data.lab.overdue.count)} overdue</span>
                ) : (
                  `${num(data.lab.readyForPickup.count)} ready for pickup`
                )
              }
            />
          </div>

          <div className="grid gap-4 xl:grid-cols-3">
            <div className="min-w-0 xl:col-span-2">
              <TodayCard today={data.today} date={date} />
            </div>
            <NowCard today={data.today} />
          </div>

          <div className="grid gap-4 xl:grid-cols-3">
            <div className="min-w-0 xl:col-span-2">
              <TrendCard />
            </div>
            <Card title="Needs attention" description="Waiting on you" icon={CalendarClock} className="h-full">
              <AttentionList items={attentionItems(data)} allClear="Nothing is overdue or waiting on you right now." />
            </Card>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <PlansCard
              base={BASE}
              title="Your treatment plans"
              waiting={data.pipeline.awaitingAcceptance}
              activePlans={data.pipeline.activePlans}
              inProgress={data.pipeline.encountersInProgress}
              empty="None of your plans are waiting on a patient."
            />
            <LabCard
              base={BASE}
              title="Your lab work"
              description="Cases you ordered"
              total={{ value: data.lab.open, caption: `open ${data.lab.open === 1 ? "case" : "cases"}` }}
              urgent={data.lab.urgent.count}
              queues={labQueues(data.lab)}
            />
          </div>
        </div>
      )}
    </Page>
  );
}
