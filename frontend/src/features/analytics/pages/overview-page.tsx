import { format } from "date-fns";
import {
  Building2,
  CalendarClock,
  ChartNoAxesColumn,
  ClipboardList,
  Clock,
  FlaskConical,
  PackageCheck,
  PackageOpen,
  RotateCw,
  Wallet,
  Zap,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";

import {
  DentalCostIcon,
  DentalScheduleIcon,
  DentistChairIcon,
  TeethIcon,
} from "@/components/dental-icons";
import type { DashboardOverview, DoctorQueue, OverviewLabCase } from "@/features/analytics/api/analytics-api";
import { TrendArea } from "@/features/analytics/components/charts";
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
  type TimelineRow,
} from "@/features/analytics/components/overview-kit";
import { BarList, EmptyNote, LoadError, PanelSkeleton } from "@/features/analytics/components/widgets";
import { useOverview, useReport } from "@/features/analytics/hooks/use-analytics";
import { groupStatuses } from "@/features/analytics/lib/appointment-groups";
import {
  METHOD_LABEL,
  bucketLabel,
  bucketTitle,
  doctorName,
  initials,
  num,
  patientName,
  pct,
  rupees,
  rupeesShort,
  words,
} from "@/features/analytics/lib/format";
import { ROW, clock, greeting, typeLabel, useLast30Days } from "@/features/analytics/lib/overview";
import { useDoctors, useTodayAppointments } from "@/features/appointments/hooks/use-appointments";
import { useCalendarEvents } from "@/features/appointments/hooks/use-calendar-events";
import { TYPE_LABELS } from "@/features/appointments/lib/appointments";
import { browserTimeZone, fromApi } from "@/features/appointments/lib/timezone";
import { Page } from "@/features/dashboard/components/page";
import { useOrganization } from "@/features/organization/hooks/use-organization";
import { parseDate } from "@/lib/time";
import { useAppSelector } from "@/store/hooks";

import { Button } from "@/components/ui/button";
import { cn } from "@/utils/cn";

const BASE = "/admin";

/** The doctor's own calendar colour, or a neutral one. Identity only: text stays in ink. */
const doctorColor = (d: { colorCode: string | null }) => d.colorCode || "var(--viz-1)";

function DoctorLabel({ queue }: { queue: DoctorQueue }) {
  const name = doctorName(queue.doctor.name);
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span
        className="grid size-8 shrink-0 place-items-center rounded-full text-2xs font-semibold text-white"
        style={{ backgroundColor: doctorColor(queue.doctor) }}
        aria-hidden
      >
        {initials(name) || "?"}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold text-contrast-higher">{name}</span>
        <span className="flex items-center gap-2 text-xs whitespace-nowrap text-contrast-medium tabular-nums">
          {queue.completed} of {queue.booked} seen
          <LateChip minutes={queue.runningLateMinutes} />
        </span>
      </span>
    </div>
  );
}

// ---- Today -------------------------------------------------------------------------

/** The clinic's day: the counts, then each chair as a timeline. */
function TodayCard({ data, date }: { data: DashboardOverview["appointments"]; date: Date | undefined }) {
  const navigate = useNavigate();
  const organization = useOrganization();
  const zone = organization.data?.timezone ?? browserTimeZone();
  const today = useTodayAppointments();
  const doctors = useDoctors();
  const { events } = useCalendarEvents(today.data, doctors.data, zone);
  const groups = groupStatuses(data.byStatus);

  // Busy chairs first: someone in the chair, then the longest queue.
  const chairs = [...data.doctors].sort(
    (a, b) => Number(Boolean(b.current)) - Number(Boolean(a.current)) || b.remaining - a.remaining,
  );
  const rows: TimelineRow[] = chairs.map((q) => ({
    id: q.doctor.id,
    label: <DoctorLabel queue={q} />,
    items: events
      .filter((e) => e.doctorId === q.doctor.id)
      .map((e) => ({
        id: e.id,
        start: e.start,
        end: e.end,
        status: e.status,
        title: e.patient,
        detail: TYPE_LABELS[e.appointmentType],
        onOpen: () => navigate(`${BASE}/patients/${e.patientId}`),
      })),
  }));

  return (
    <Card
      title="Today"
      description={`${date ? format(date, "EEEE, d MMMM") : "Today"} · ${num(data.total)} booked`}
      icon={DentalScheduleIcon}
      detailed
      action={{ to: `${BASE}/appointments`, label: "Calendar" }}
      className="h-full"
    >
      <Counts
        items={[
          { label: "Seen", value: groups.completed },
          { label: "In clinic", value: groups.inClinic, tone: "live" },
          { label: "Still to come", value: data.remaining },
          { label: "Overdue", value: data.overdue, tone: "warning" },
        ]}
      />
      <div className="mt-4 flex flex-1 flex-col border-t border-border pt-4">
        {today.isPending && chairs.length > 0 ? (
          <PanelSkeleton className="h-40 shadow-none" rows={3} />
        ) : (
          <DayTimeline
            rows={rows}
            now={fromApi(new Date().toISOString(), zone)}
            empty={
              <span className="flex flex-col items-center gap-2">
                <DentistChairIcon className="size-8 text-contrast-low" />
                No doctor has an appointment today.
              </span>
            }
          />
        )}
      </div>
    </Card>
  );
}

/** Who's in each chair now, then who's coming next across the clinic. */
function UpNextCard({ data }: { data: DashboardOverview["appointments"] }) {
  const navigate = useNavigate();
  const inChair = data.doctors.filter((q) => q.current);
  const upcoming = data.upcoming.slice(0, 5);
  return (
    <Card
      title="Up next"
      description={`${num(data.remaining)} still to come today`}
      icon={Clock}
      action={{ to: `${BASE}/current`, label: "Queue" }}
      className="h-full"
    >
      {inChair.length ? (
        <div className="mb-3 rounded-xl bg-primary/[0.06] p-2">
          <p className="px-2 pt-1 pb-1 text-2xs font-semibold tracking-wide text-primary uppercase">In the chair</p>
          <ul className="flex flex-col">
            {inChair.map((q) => (
              <li key={q.doctor.id}>
                <button type="button" onClick={() => navigate(`${BASE}/patients/${q.current!.patient.id}`)} className={ROW}>
                  <LiveDot />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-contrast-higher">
                      {patientName(q.current!.patient)}
                    </span>
                    <span className="block truncate text-xs text-contrast-medium">
                      {doctorName(q.doctor.name)} · {typeLabel(q.current!.appointmentType)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {upcoming.length === 0 ? (
        <EmptyNote className="my-auto py-6">Nobody else is booked for today.</EmptyNote>
      ) : (
        <ul className="-mx-2 flex flex-col">
          {upcoming.map((a) => (
            <li key={a.id}>
              <button type="button" onClick={() => navigate(`${BASE}/patients/${a.patient.id}`)} className={ROW}>
                <span className="w-20 shrink-0 whitespace-nowrap text-sm font-medium tabular-nums text-contrast-higher">{clock(a.startsAt)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-contrast-higher">{patientName(a.patient)}</span>
                  <span className="flex items-center gap-1.5 truncate text-xs text-contrast-medium">
                    <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: doctorColor(a.doctor) }} aria-hidden />
                    <span className="truncate">
                      {doctorName(a.doctor.name)} · {typeLabel(a.appointmentType)}
                    </span>
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {data.upcoming.length > upcoming.length ? (
        <p className="mt-auto px-1 pt-2 text-xs text-contrast-medium">
          and {data.upcoming.length - upcoming.length} more later today
        </p>
      ) : null}
    </Card>
  );
}

// ---- Last 30 days -------------------------------------------------------------------------

function TrendCard() {
  const filters = useLast30Days();
  const summary = useReport("overviewSummary", filters);
  const revenue = useReport("overviewRevenue", filters);
  const m = summary.data?.metrics;
  const g = revenue.data?.period.granularity ?? "day";
  const points = (revenue.data?.collections.series ?? []).map((r) => ({
    label: bucketLabel(r.bucket, g),
    title: bucketTitle(r.bucket, g),
    net: Number(r.net),
  }));

  return (
    <Card
      title="Last 30 days"
      description="Compared with the 30 days before"
      icon={ChartNoAxesColumn}
      action={{ to: `${BASE}/analytics`, label: "Analytics" }}
      className="h-full"
    >
      {summary.isError ? (
        <EmptyNote>Couldn't load the last 30 days.</EmptyNote>
      ) : (
        <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <TrendFigure label="Net collections" value={m ? rupees(m.netCollections?.value) : "…"} metric={m?.netCollections} />
          <TrendFigure label="Completed visits" value={m ? num(m.completedAppointments?.value) : "…"} metric={m?.completedAppointments} />
          <TrendFigure label="New patients" value={m ? num(m.newPatients?.value) : "…"} metric={m?.newPatients} />
          <TrendFigure label="No-show rate" value={m ? pct(m.noShowRate?.value) : "…"} metric={m?.noShowRate} goodWhen="down" />
        </dl>
      )}
      <div className="mt-4 border-t border-border pt-4">
        <p className="mb-2 text-xs font-medium text-contrast-medium">Collections per day</p>
        {revenue.isPending ? (
          <div className="h-[200px] animate-pulse rounded-lg bg-contrast-higher/[0.04]" />
        ) : revenue.isError ? (
          <EmptyNote>Couldn't load collections.</EmptyNote>
        ) : (
          <TrendArea
            data={points}
            series={[{ key: "net", label: "Net collections", color: "var(--viz-1)", format: rupees }]}
            tick={rupeesShort}
            height={200}
            empty="No payments in the last 30 days."
          />
        )}
      </div>
    </Card>
  );
}

// ---- Needs attention ----------------------------------------------------------------------

function attentionItems(data: DashboardOverview): Attention[] {
  const late = data.appointments.doctors.filter((q) => q.runningLateMinutes > 0);
  const { lab, pipeline, collections, appointments } = data;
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
      count: appointments.overdue,
      title: "Appointments overdue",
      detail: "Start time passed, patient not seen",
      to: `${BASE}/appointments`,
      severity: "warning",
    },
    {
      key: "late",
      icon: Clock,
      count: late.length,
      title: late.length === 1 ? "Doctor running late" : "Doctors running late",
      detail: late.map((q) => `${doctorName(q.doctor.name)} ${q.runningLateMinutes} min`).join(", "),
      to: `${BASE}/current`,
      severity: "warning",
    },
    {
      key: "lab-unassigned",
      icon: Building2,
      count: lab.unassigned.count,
      title: "Lab cases without a lab",
      detail: "Assign a lab to send them out",
      to: `${BASE}/labs?status=unassigned`,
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
      title: "Plans awaiting a yes",
      detail: `${rupees(pipeline.awaitingAcceptance.value)} proposed`,
      to: `${BASE}/analytics?tab=treatments`,
      severity: "info",
    },
    {
      key: "dues",
      icon: Wallet,
      count: collections.outstanding.patientsWithDues,
      title: "Patients with dues",
      detail: `${rupees(collections.outstanding.total)} outstanding`,
      to: `${BASE}/analytics?tab=dues`,
      severity: "info",
    },
  ];
}

// ---- Money and lab work -------------------------------------------------------------------

function PaymentsCard({ collections }: { collections: DashboardOverview["collections"] }) {
  const rows = collections.byMethod
    .filter((m) => m.paid || m.refunded)
    .sort((a, b) => b.net - a.net)
    .map((m) => ({
      key: m.method,
      label: METHOD_LABEL[m.method] ?? words(m.method),
      value: Math.max(0, m.net),
      display: rupees(m.net),
    }));
  return (
    <Card
      title="Payments today"
      description="By payment method"
      icon={DentalCostIcon}
      detailed
      action={{ to: `${BASE}/analytics?tab=revenue`, label: "Revenue" }}
      className="h-full"
    >
      <div className="mb-3">
        <p className="text-lg leading-none font-semibold tracking-tight tabular-nums text-contrast-higher">
          {rupees(collections.today.net)}
        </p>
        <p className="mt-1 text-xs text-contrast-medium">
          {num(collections.today.transactions)} {collections.today.transactions === 1 ? "payment" : "payments"}
        </p>
      </div>
      <div className="mb-3">
        <BarList rows={rows} color="var(--viz-1)" limit={4} empty="No payments recorded yet today." />
      </div>
      <dl className="mt-auto grid grid-cols-2 gap-3 border-t border-border pt-3">
        <div>
          <dt className="text-xs text-contrast-medium">Received</dt>
          <dd className="text-sm font-semibold tabular-nums text-contrast-higher">{rupees(collections.today.paid)}</dd>
        </div>
        <div>
          <dt className="text-xs text-contrast-medium">Refunded</dt>
          <dd className="text-sm font-semibold tabular-nums text-contrast-higher">{rupees(collections.today.refunded)}</dd>
        </div>
      </dl>
    </Card>
  );
}

const labCase = (c: OverviewLabCase) => ({
  id: c.id,
  status: c.status,
  priority: c.priority,
  expectedReturnDate: c.expectedReturnDate,
  patient: c.patient,
  line: `${c.labItem.name} · ${c.lab?.name ?? "No lab yet"}`,
});

function labQueues(lab: DashboardOverview["lab"]): LabQueue[] {
  return [
    { key: "overdue", label: "Overdue", alarm: true, to: `${BASE}/labs`, ...lab.overdue, cases: lab.overdue.cases.map(labCase) },
    { key: "unassigned", label: "No lab", to: `${BASE}/labs?status=unassigned`, ...lab.unassigned, cases: lab.unassigned.cases.map(labCase) },
    { key: "ready", label: "Ready", to: `${BASE}/labs?status=ready`, ...lab.readyForPickup, cases: lab.readyForPickup.cases.map(labCase) },
    { key: "fit", label: "To fit", to: `${BASE}/labs?status=received`, ...lab.awaitingDelivery, cases: lab.awaitingDelivery.cases.map(labCase) },
  ];
}

// ---- Page -------------------------------------------------------------------------------

function OverviewSkeleton() {
  return (
    <div className="flex flex-col gap-4 pb-6" aria-busy="true">
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <KpiSkeleton key={i} />
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <PanelSkeleton className="h-80 xl:col-span-2" rows={6} />
        <PanelSkeleton className="h-80" rows={6} />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <PanelSkeleton className="h-80 xl:col-span-2" rows={5} />
        <PanelSkeleton className="h-80" rows={5} />
      </div>
    </div>
  );
}

/**
 * The clinic today, at a glance. Four headline figures; the day as a timeline per chair
 * beside who's in and who's next; the last 30 days beside everything waiting on someone;
 * then today's payments, plans and lab work. It refreshes itself every minute.
 */
export default function OverviewPage() {
  const user = useAppSelector((s) => s.auth.user);
  const { data, isPending, isError, error, refetch, isFetching } = useOverview();

  const date = data ? parseDate(data.date) : undefined;
  const updated = data ? format(new Date(data.generatedAt), "h:mm a") : null;

  return (
    <Page
      title={user?.firstName ? `${greeting()}, ${user.firstName}` : "Overview"}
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
            <Link to={`${BASE}/appointments`}>
              <CalendarClock />
              Appointments
            </Link>
          </Button>
        </>
      }
    >
      {isPending ? (
        <OverviewSkeleton />
      ) : isError ? (
        <LoadError error={error} onRetry={() => refetch()} what="today's overview" />
      ) : (
        <div className="flex flex-col gap-4 pb-6">
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            <Kpi
              label="Appointments today"
              value={num(data.appointments.total)}
              icon={DentalScheduleIcon}
              detailed
              to={`${BASE}/current`}
              footer={
                <>
                  {num(data.appointments.remaining)} still to come
                  {data.appointments.overdue > 0 ? (
                    <span className="font-medium text-warning-darker dark:text-warning"> · {data.appointments.overdue} overdue</span>
                  ) : null}
                </>
              }
            />
            <Kpi
              label="Collected today"
              value={rupees(data.collections.today.net)}
              icon={DentalCostIcon}
              detailed
              to={`${BASE}/analytics?tab=revenue`}
              footer={`${num(data.collections.today.transactions)} ${data.collections.today.transactions === 1 ? "payment" : "payments"}`}
            />
            <Kpi
              label="Outstanding dues"
              value={rupees(data.collections.outstanding.total)}
              icon={Wallet}
              to={`${BASE}/analytics?tab=dues`}
              footer={`${num(data.collections.outstanding.patientsWithDues)} ${
                data.collections.outstanding.patientsWithDues === 1 ? "patient owes" : "patients owe"
              }`}
            />
            <Kpi
              label="New patients today"
              value={num(data.pipeline.newPatientsToday)}
              icon={TeethIcon}
              detailed
              to={`${BASE}/patients`}
              footer={`${num(data.pipeline.encountersInProgress)} ${data.pipeline.encountersInProgress === 1 ? "visit" : "visits"} in progress`}
            />
          </div>

          <div className="grid gap-4 xl:grid-cols-3">
            <div className="min-w-0 xl:col-span-2">
              <TodayCard data={data.appointments} date={date} />
            </div>
            <UpNextCard data={data.appointments} />
          </div>

          <div className="grid gap-4 xl:grid-cols-3">
            <div className="min-w-0 xl:col-span-2">
              <TrendCard />
            </div>
            <Card title="Needs attention" description="Waiting on someone at the clinic" icon={CalendarClock} className="h-full">
              <AttentionList items={attentionItems(data)} allClear="Nothing is overdue, late or waiting on the clinic right now." />
            </Card>
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <PaymentsCard collections={data.collections} />
            <PlansCard
              base={BASE}
              title="Treatment plans"
              waiting={data.pipeline.awaitingAcceptance}
              activePlans={data.pipeline.activePlans}
              inProgress={data.pipeline.encountersInProgress}
              action={{ to: `${BASE}/analytics?tab=treatments`, label: "Plans" }}
              empty="No plans are waiting on a patient."
            />
            <div className="min-w-0 md:col-span-2 xl:col-span-1">
              <LabCard
                base={BASE}
                title="Lab work"
                description="Cases waiting on the clinic"
                total={{
                  value: data.lab.overdue.count + data.lab.unassigned.count + data.lab.readyForPickup.count + data.lab.awaitingDelivery.count,
                  caption: "cases need attention",
                }}
                urgent={data.lab.urgent.count}
                queues={labQueues(data.lab)}
              />
            </div>
          </div>
        </div>
      )}
    </Page>
  );
}
