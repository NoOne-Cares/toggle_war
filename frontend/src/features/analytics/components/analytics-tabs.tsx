import { format } from "date-fns";
import { Wallet } from "lucide-react";
import type { ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";

import {
  BracesIcon,
  DentalCostIcon,
  DentalCrownIcon,
  DentalScheduleIcon,
  DentalSurgeryIcon,
  DentistChairIcon,
  HygienicIcon,
  ProsthesisIcon,
  TeethIcon,
  ToothDrillIcon,
} from "@/components/dental-icons";
import type {
  AgingBucket,
  AnalyticsFilters,
  AnalyticsPeriod,
  Metric,
  SummaryMetricKey,
} from "@/features/analytics/api/analytics-api";
import { Columns, Heatmap, TrendArea, type Point, type Series } from "@/features/analytics/components/charts";
import {
  BarList,
  Delta,
  EmptyNote,
  Facts,
  Figure,
  LoadError,
  Meter,
  Panel,
  PanelSkeleton,
  Ring,
  SegmentBar,
  StatTile,
  type Tone,
} from "@/features/analytics/components/widgets";
import { useReceivables, useReport, type ReportData } from "@/features/analytics/hooks/use-analytics";
import { APPOINTMENT_GROUPS, groupStatuses } from "@/features/analytics/lib/appointment-groups";
import {
  METHOD_LABEL,
  bucketLabel,
  bucketTitle,
  days,
  doctorName,
  entries,
  initials,
  num,
  numShort,
  patientName,
  pct,
  plural,
  rupees,
  rupeesShort,
  words,
} from "@/features/analytics/lib/format";
import { TYPE_LABELS } from "@/features/appointments/lib/appointments";
import type { AppointmentType } from "@/features/appointments/api/appointments-api";
import { STATUS_META as LAB_STATUS, treatmentTypeLabel } from "@/features/labs/lib/labs";
import type { LabCaseStatus, LabTreatmentType } from "@/features/labs/api/labs-api";

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/utils/cn";

const BASE = "/admin";

export type TabProps = { filters: AnalyticsFilters };

// ---- helpers ------------------------------------------------------------------

/** API series → chart points, labelled for the period's bucket size. */
function points<T extends { bucket: string }>(
  series: T[] | undefined,
  period: AnalyticsPeriod | undefined,
  pick: (row: T) => Record<string, number>,
): Point[] {
  const g = period?.granularity ?? "day";
  return (series ?? []).map((row) => ({
    label: bucketLabel(row.bucket, g),
    title: bucketTitle(row.bucket, g),
    ...pick(row),
  }));
}

const moneySeries = (key: string, label: string, color = "var(--viz-1)"): Series => ({
  key,
  label,
  color,
  format: rupees,
});
const countSeries = (key: string, label: string, color = "var(--viz-1)"): Series => ({
  key,
  label,
  color,
  format: num,
});

const per = (period?: AnalyticsPeriod) =>
  period ? ({ day: "per day", week: "per week", month: "per month" } as const)[period.granularity] : "";

const typeLabel = (t: string) => TYPE_LABELS[t as AppointmentType] ?? words(t);

function Grid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("grid gap-3", className)}>{children}</div>;
}

function TabSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <Grid className="grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <StatTile key={i} label="Loading" value="" loading />
        ))}
      </Grid>
      <Grid className="lg:grid-cols-3">
        <PanelSkeleton className="h-72 lg:col-span-2" rows={6} />
        <PanelSkeleton className="h-72" rows={6} />
      </Grid>
    </div>
  );
}

/** Shared loading / error handling for a report. */
function Guard<T>({
  query,
  what,
  children,
}: {
  query: { data: T | undefined; isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown };
  what: string;
  children: (data: T) => ReactNode;
}) {
  if (query.isPending) return <TabSkeleton />;
  if (query.isError || !query.data) return <LoadError error={query.error} onRetry={() => query.refetch()} what={what} />;
  return <>{children(query.data)}</>;
}

function PersonCell({ name, sub, color }: { name: string; sub?: ReactNode; color?: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <span
        className={cn(
          "grid size-7 shrink-0 place-items-center rounded-full text-2xs font-semibold",
          color ? "text-white" : "bg-contrast-higher/8 text-contrast-medium",
        )}
        style={color ? { backgroundColor: color } : undefined}
        aria-hidden
      >
        {initials(name) || "?"}
      </span>
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-contrast-higher">{name}</p>
        {sub ? <p className="truncate text-xs text-contrast-medium">{sub}</p> : null}
      </div>
    </div>
  );
}

const NUM = "text-right tabular-nums";

/** A link to another tab that keeps the range and doctor. */
function useTabHref() {
  const [params] = useSearchParams();
  return (tab: string) => {
    const next = new URLSearchParams(params);
    next.set("tab", tab);
    return `?${next}`;
  };
}

// ---- Summary ------------------------------------------------------------------------

const SUMMARY_TILES: {
  key: SummaryMetricKey;
  label: string;
  format: (v: number | null) => string;
  goodWhen?: "up" | "down";
  icon?: React.ComponentType<{ className?: string }>;
  tone?: Tone;
  detailed?: boolean;
  tab?: string;
}[] = [
  { key: "netCollections", label: "Net collections", format: rupees, icon: DentalCostIcon, tone: "green", detailed: true, tab: "revenue" },
  { key: "producedValue", label: "Treatment delivered", format: rupees, icon: ToothDrillIcon, tone: "teal", detailed: true, tab: "treatments" },
  { key: "totalAppointments", label: "Appointments", format: num, icon: DentalScheduleIcon, detailed: true, tab: "appointments" },
  { key: "newPatients", label: "New patients", format: num, icon: TeethIcon, tone: "pink", detailed: true, tab: "patients" },
  { key: "completedAppointments", label: "Completed visits", format: num },
  { key: "visitingPatients", label: "Patients seen", format: num },
  { key: "avgCollectionPerVisitingPatient", label: "Collected per patient", format: rupees },
  { key: "planAcceptanceRate", label: "Plan acceptance", format: (v) => pct(v) },
  { key: "noShowRate", label: "No-show rate", format: (v) => pct(v, 1), goodWhen: "down" },
  { key: "cancellationRate", label: "Cancellation rate", format: (v) => pct(v, 1), goodWhen: "down" },
];

export function SummaryTab({ filters }: TabProps) {
  const summary = useReport("summary", filters);
  const revenue = useReport("revenue", filters);
  const appts = useReport("appointments", filters);
  const tabHref = useTabHref();
  return (
    <Guard query={summary} what="the summary">
      {(s) => {
        const tiles = SUMMARY_TILES.filter((t) => s.metrics[t.key]);
        return (
          <div className="flex flex-col gap-3">
            <Grid className="grid-cols-2 lg:grid-cols-4">
              {tiles.slice(0, 4).map((t) => (
                <MetricTile key={t.key} tile={t} metric={s.metrics[t.key]!} href={t.tab ? tabHref(t.tab) : undefined} />
              ))}
            </Grid>
            <Grid className="grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
              {tiles.slice(4).map((t) => (
                <MetricTile key={t.key} tile={t} metric={s.metrics[t.key]!} href={t.tab ? tabHref(t.tab) : undefined} compact />
              ))}
            </Grid>

            <Grid className="lg:grid-cols-2">
              {revenue.isError ? null : (
                <Panel
                  title="Collections"
                  description={`Payments less refunds, ${per(revenue.data?.period)}`}
                  icon={DentalCostIcon}
                  detailed
                  tone="green"
                  stale={revenue.isPlaceholderData}
                >
                  {revenue.data ? (
                    <TrendArea
                      data={points(revenue.data.collections.series, revenue.data.period, (r) => ({ net: Number(r.net) }))}
                      series={[moneySeries("net", "Net collections")]}
                      tick={rupeesShort}
                    />
                  ) : (
                    <div className="h-[220px]" />
                  )}
                </Panel>
              )}
              <Panel
                title="Appointments"
                description={`How each ${appts.data?.period.granularity ?? "day"}'s bookings turned out`}
                icon={DentalScheduleIcon}
                detailed
                stale={appts.isPlaceholderData}
                className={revenue.isError ? "lg:col-span-2" : undefined}
              >
                {appts.data ? <AppointmentColumns data={appts.data} /> : <div className="h-[244px]" />}
              </Panel>
            </Grid>
          </div>
        );
      }}
    </Guard>
  );
}

function MetricTile({
  tile,
  metric,
  href,
  compact,
}: {
  tile: (typeof SUMMARY_TILES)[number];
  metric: Metric;
  href?: string;
  compact?: boolean;
}) {
  return (
    <StatTile
      label={tile.label}
      value={tile.format(metric.value)}
      icon={compact ? undefined : tile.icon}
      tone={tile.tone}
      detailed={tile.detailed}
      to={href}
      className={compact ? "[&>span]:text-xl" : undefined}
      footer={
        <span className="flex flex-wrap items-center gap-x-1.5">
          <Delta metric={metric} goodWhen={tile.goodWhen} />
          {metric.previous != null && !compact ? (
            <span className="text-contrast-low">from {tile.format(metric.previous)}</span>
          ) : null}
        </span>
      }
    />
  );
}

function AppointmentColumns({ data }: { data: ReportData<"appointments"> }) {
  return (
    <Columns
      data={points(data.series, data.period, (row) => groupStatuses(row))}
      series={APPOINTMENT_GROUPS.map((g) => countSeries(g.key, g.label, g.color))}
      tick={numShort}
      empty="No appointments in this range."
    />
  );
}

// ---- Revenue ------------------------------------------------------------------------

export function RevenueTab({ filters }: TabProps) {
  const revenue = useReport("revenue", filters);
  return (
    <Guard query={revenue} what="revenue">
      {(r) => {
        const { collections: c, production: p, lab } = r;
        const methods = c.byMethod
          .filter((m) => m.paid || m.refunded)
          .sort((a, b) => b.net - a.net)
          .map((m) => ({ key: m.method, label: METHOD_LABEL[m.method] ?? words(m.method), value: Math.max(0, m.net), display: rupees(m.net) }));
        return (
          <div className={cn("flex flex-col gap-3 transition-opacity duration-300", revenue.isPlaceholderData && "opacity-60")}>
            <Grid className="lg:grid-cols-3">
              <Panel
                title="Net collections"
                description="Payments received less refunds, for the whole clinic"
                icon={DentalCostIcon}
                detailed
                tone="green"
                className="lg:col-span-2"
              >
                <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
                  <Figure
                    value={rupees(c.net)}
                    caption={
                      <span className="flex items-center gap-1.5">
                        <Delta metric={{ changePct: c.changePct, delta: null }} />
                        <span className="text-contrast-low">from {rupees(c.previousNet)}</span>
                      </span>
                    }
                  />
                  <Facts
                    className="min-w-64 flex-1 sm:max-w-sm"
                    items={[
                      { label: "Received", value: rupees(c.paid) },
                      { label: "Refunded", value: rupees(c.refunded) },
                      { label: "Payments", value: num(c.transactions) },
                    ]}
                  />
                </div>
                <TrendArea
                  data={points(c.series, r.period, (row) => ({ net: Number(row.net) }))}
                  series={[moneySeries("net", "Net collections")]}
                  tick={rupeesShort}
                  height={240}
                />
              </Panel>
              <Panel title="How patients paid" description="Net of refunds, by method" icon={Wallet} tone="green">
                <BarList rows={methods} color="var(--viz-3)" empty="No payments in this range." />
              </Panel>
            </Grid>

            <Grid className="lg:grid-cols-3">
              <Panel
                title="Production"
                description="Value of treatment completed and lab work ordered"
                icon={ToothDrillIcon}
                detailed
                tone="teal"
                className="lg:col-span-2"
              >
                <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
                  <Figure value={rupees(p.total)} caption="Total produced" />
                  <SegmentBar
                    className="min-w-64 flex-1 sm:max-w-sm"
                    legend="inline"
                    parts={[
                      { key: "treatment", label: "Treatment", value: Number(p.treatment), color: "var(--viz-1)", display: rupees(p.treatment) },
                      { key: "lab", label: "Lab", value: Number(p.lab), color: "var(--viz-2)", display: rupees(p.lab) },
                    ]}
                  />
                </div>
                <Columns
                  data={points(p.treatmentSeries, r.period, (row) => ({ value: Number(row.value) }))}
                  series={[moneySeries("value", "Treatment completed")]}
                  tick={rupeesShort}
                  empty="No treatment completed in this range."
                />
              </Panel>
              <Panel title="Lab margin" description="On cases that have a lab cost" icon={DentalCrownIcon} detailed tone="violet">
                <div className="flex items-center gap-4">
                  <Ring value={lab.marginPct} label="margin" color="var(--viz-7)" size={104} />
                  <Facts
                    className="flex-1 grid-cols-1!"
                    items={[
                      { label: "Charged to patients", value: rupees(lab.charges) },
                      { label: "Lab costs", value: rupees(lab.costs) },
                      { label: "Gross margin", value: rupees(lab.grossMargin) },
                    ]}
                  />
                </div>
                <Facts
                  className="mt-auto border-t border-border pt-3"
                  items={[
                    { label: "Paid to labs", value: rupees(lab.paidToLabs) },
                    { label: "Cases without a cost", value: num(lab.casesWithoutCost) },
                  ]}
                />
              </Panel>
            </Grid>

            <Panel title="Top paying patients" description="By net amount paid in this range" icon={TeethIcon} detailed tone="pink">
              {r.topPayingPatients.length === 0 ? (
                <EmptyNote>No payments in this range.</EmptyNote>
              ) : (
                <div className="-mx-4 -mb-4 overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="pl-4">Patient</TableHead>
                        <TableHead className={NUM}>Paid</TableHead>
                        <TableHead className={NUM}>Refunded</TableHead>
                        <TableHead className={cn(NUM, "pr-4")}>Net</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {r.topPayingPatients.map((row) => (
                        <TableRow key={row.patient.id}>
                          <TableCell className="pl-4">
                            <Link to={`${BASE}/patients/${row.patient.id}`} className="outline-none hover:underline focus-visible:underline">
                              <PersonCell name={patientName(row.patient)} sub={row.patient.phone} />
                            </Link>
                          </TableCell>
                          <TableCell className={NUM}>{rupees(row.paid)}</TableCell>
                          <TableCell className={cn(NUM, "text-contrast-medium")}>{rupees(row.refunded)}</TableCell>
                          <TableCell className={cn(NUM, "pr-4 font-semibold")}>{rupees(row.net)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </Panel>
          </div>
        );
      }}
    </Guard>
  );
}

// ---- Dues -----------------------------------------------------------------------------

// Older debt is darker: one hue, light → dark, starting no lighter than an ordinal mark may.
const AGING: { key: AgingBucket; label: string; color: string }[] = [
  { key: "0-30", label: "Up to 30 days", color: "var(--viz-seq-250)" },
  { key: "31-60", label: "31–60 days", color: "var(--viz-seq-350)" },
  { key: "61-90", label: "61–90 days", color: "var(--viz-seq-450)" },
  { key: "90+", label: "Over 90 days", color: "var(--viz-seq-650)" },
];

export function DuesTab() {
  const receivables = useReceivables();
  return (
    <Guard query={receivables} what="dues">
      {(d) => (
        <div className="flex flex-col gap-3">
          <Grid className="grid-cols-2 lg:grid-cols-4">
            <StatTile label="Outstanding" value={rupees(d.totalOutstanding)} icon={Wallet} tone="orange" footer={`As of ${format(new Date(d.asOf), "d MMM, h:mm a")}`} />
            <StatTile label="Patients who owe" value={num(d.patientsWithDues)} icon={TeethIcon} detailed tone="pink" footer="With a balance due" />
            <StatTile label="Patient credit" value={rupees(d.totalCredit)} icon={DentalCostIcon} detailed tone="green" footer={`${num(d.patientsInCredit)} paid in advance`} />
            <StatTile
              label="Over 90 days"
              value={rupees(d.aging["90+"])}
              icon={HygienicIcon}
              detailed
              tone="gray"
              footer={d.totalOutstanding ? `${pct((Number(d.aging["90+"]) / Number(d.totalOutstanding)) * 100)} of all dues` : "Nothing overdue"}
            />
          </Grid>
          <Grid className="lg:grid-cols-3">
            <Panel title="How old the dues are" description="Payments settle the oldest charges first" icon={Wallet} tone="orange">
              <BarList
                rows={AGING.map((a) => ({ key: a.key, label: a.label, value: Number(d.aging[a.key]), display: rupees(d.aging[a.key]), color: a.color }))}
                empty="No one owes the clinic anything."
              />
            </Panel>
            <Panel
              title="Largest balances"
              description="Who owes the most, and for how long"
              icon={TeethIcon}
              detailed
              tone="pink"
              className="lg:col-span-2"
            >
              {d.topDebtors.length === 0 ? (
                <EmptyNote>No outstanding balances.</EmptyNote>
              ) : (
                <div className="-mx-4 -mb-4 overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="pl-4">Patient</TableHead>
                        <TableHead className={NUM}>Charged</TableHead>
                        <TableHead className={NUM}>Paid</TableHead>
                        <TableHead className={NUM}>Balance</TableHead>
                        <TableHead className={cn(NUM, "pr-4")}>Oldest unpaid</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {d.topDebtors.map((row) => (
                        <TableRow key={row.patient.id}>
                          <TableCell className="pl-4">
                            <Link to={`${BASE}/patients/${row.patient.id}`} className="outline-none hover:underline focus-visible:underline">
                              <PersonCell name={patientName(row.patient)} sub={row.patient.phone} />
                            </Link>
                          </TableCell>
                          <TableCell className={cn(NUM, "text-contrast-medium")}>{rupees(row.charged)}</TableCell>
                          <TableCell className={cn(NUM, "text-contrast-medium")}>{rupees(Number(row.paid) - Number(row.refunded))}</TableCell>
                          <TableCell className={cn(NUM, "font-semibold")}>{rupees(row.balance)}</TableCell>
                          <TableCell
                            className={cn(
                              NUM,
                              "pr-4",
                              (row.oldestUnpaidDays ?? 0) > 60 ? "font-medium text-error-dark dark:text-error-light" : "text-contrast-medium",
                            )}
                          >
                            {row.oldestUnpaidDays == null ? "—" : `${row.oldestUnpaidDays} days`}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </Panel>
          </Grid>
        </div>
      )}
    </Guard>
  );
}

// ---- Appointments --------------------------------------------------------------------

export function AppointmentsTab({ filters }: TabProps) {
  const appts = useReport("appointments", filters);
  return (
    <Guard query={appts} what="appointment analytics">
      {(a) => {
        const u = a.utilization;
        const hours = (m: number) => `${num(Math.round(Number(m) / 60))} h`;
        return (
          <div className={cn("flex flex-col gap-3 transition-opacity duration-300", appts.isPlaceholderData && "opacity-60")}>
            <Grid className="grid-cols-2 lg:grid-cols-4">
              <StatTile label="Appointments" value={num(a.total)} icon={DentalScheduleIcon} detailed footer={`${num(a.byStatus.completed ?? 0)} completed`} />
              <StatTile label="Completion rate" value={pct(a.rates.completionRate)} icon={DentalSurgeryIcon} detailed tone="green" footer="Of appointments that are due" />
              <StatTile label="No-show rate" value={pct(a.rates.noShowRate, 1)} icon={DentistChairIcon} detailed tone="orange" footer={`${num(a.byStatus.no_show ?? 0)} didn't arrive`} />
              <StatTile label="Cancellation rate" value={pct(a.rates.cancellationRate, 1)} icon={DentalScheduleIcon} detailed tone="gray" footer={`${num(a.byStatus.cancelled ?? 0)} cancelled`} />
            </Grid>

            <Panel title="Bookings over time" description={`Every appointment ${per(a.period)}, by how it turned out`} icon={DentalScheduleIcon} detailed>
              <AppointmentColumns data={a} />
            </Panel>

            <Grid className="lg:grid-cols-3">
              <Panel title="Chair utilisation" description="Booked time against opening hours on working days" icon={DentistChairIcon} detailed tone="teal">
                <div className="flex items-center gap-5">
                  <Ring value={u.utilizationPct} label="booked" color="var(--viz-3)" />
                  <Facts
                    className="flex-1 grid-cols-1!"
                    items={[
                      { label: "Booked", value: hours(u.bookedMinutes) },
                      { label: "Available", value: hours(u.capacityMinutes) },
                      { label: "Opening hours", value: `${u.openingTime} – ${u.closingTime}` },
                    ]}
                  />
                </div>
                <div className="mt-auto border-t border-border pt-3">
                  <h3 className="mb-2 text-xs font-semibold text-contrast-medium">Patients seen</h3>
                  <SegmentBar
                    legend="inline"
                    parts={[
                      { key: "returning", label: "Returning", value: a.visitingPatients.returning, color: "var(--viz-1)" },
                      { key: "new", label: "New", value: a.visitingPatients.new, color: "var(--viz-2)" },
                    ]}
                  />
                </div>
              </Panel>
              <Panel title="Busiest hours" description="Appointments by weekday and start time" icon={DentalScheduleIcon} detailed className="lg:col-span-2">
                <Heatmap cells={a.heatmap} openingTime={u.openingTime} closingTime={u.closingTime} />
              </Panel>
            </Grid>

            <Grid className="md:grid-cols-2">
              <Panel title="By treatment" description="What patients came in for" icon={ToothDrillIcon} detailed tone="teal">
                <BarList rows={entries(a.byType).map((e) => ({ key: e.key, label: typeLabel(e.key), value: e.value, display: num(e.value) }))} limit={8} />
              </Panel>
              <Panel title="By booking source" description="Where appointments were made" icon={BracesIcon} detailed tone="violet">
                <BarList
                  rows={entries(a.bySource).map((e) => ({ key: e.key, label: words(e.key), value: e.value, display: num(e.value) }))}
                  color="var(--viz-7)"
                  limit={8}
                />
              </Panel>
            </Grid>
          </div>
        );
      }}
    </Guard>
  );
}

// ---- Patients ---------------------------------------------------------------------------

export function PatientsTab({ filters }: TabProps) {
  const patients = useReport("patients", filters);
  return (
    <Guard query={patients} what="patient analytics">
      {(p) => {
        const v = p.visitingPatients;
        return (
          <div className={cn("flex flex-col gap-3 transition-opacity duration-300", patients.isPlaceholderData && "opacity-60")}>
            <Grid className="grid-cols-2 lg:grid-cols-4">
              <StatTile
                label="New patients"
                value={num(p.newPatients.value)}
                icon={TeethIcon}
                detailed
                tone="pink"
                footer={<Delta metric={p.newPatients} />}
              />
              <StatTile
                label="Came in for treatment"
                value={pct(p.conversion.conversionRate)}
                icon={DentistChairIcon}
                detailed
                tone="green"
                footer={`${num(p.conversion.converted)} of the new patients`}
              />
              <StatTile label="Patients seen" value={num(v.total)} icon={HygienicIcon} detailed footer={`${num(v.new)} new · ${num(v.returning)} returning`} />
              <StatTile label="Returning" value={pct(v.retentionRate)} icon={BracesIcon} detailed tone="violet" footer="Of patients seen had visited before" />
            </Grid>

            <Grid className="lg:grid-cols-3">
              <Panel title="New registrations" description={`Patients added ${per(p.period)}`} icon={TeethIcon} detailed tone="pink" className="lg:col-span-2">
                <Columns
                  data={points(p.series, p.period, (row) => ({ count: Number(row.count) }))}
                  series={[countSeries("count", "New patients", "var(--viz-5)")]}
                  tick={numShort}
                  empty="No new patients in this range."
                />
              </Panel>
              <Panel title="Who they are" description="New patients by gender and age" icon={HygienicIcon} detailed>
                <SegmentBar
                  parts={entries(p.byGender).map((e, i) => ({
                    key: e.key,
                    label: words(e.key),
                    value: e.value,
                    color: ["var(--viz-1)", "var(--viz-2)", "var(--viz-3)", "var(--viz-4)"][Math.min(i, 3)],
                  }))}
                  empty="No gender recorded."
                />
                <h3 className="mt-5 mb-2 text-xs font-semibold text-contrast-medium">Age</h3>
                <BarList
                  rows={Object.entries(p.byAgeBand ?? {}).map(([band, n]) => ({ key: band, label: words(band), value: Number(n), display: num(n) }))}
                  color="var(--viz-seq-450)"
                  empty="No ages recorded."
                />
              </Panel>
            </Grid>

            <Grid className="lg:grid-cols-3">
              <Panel title="Where patients come from" description="Registrations by source, and how many went on to complete a visit" icon={BracesIcon} detailed tone="violet" className="lg:col-span-2">
                {p.bySource.length === 0 ? (
                  <EmptyNote>No sources recorded in this range.</EmptyNote>
                ) : (
                  <div className="-mx-4 -mb-4 overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="pl-4">Source</TableHead>
                          <TableHead className={NUM}>Patients</TableHead>
                          <TableHead className={NUM}>Converted</TableHead>
                          <TableHead className="w-48 pr-4">Conversion</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {[...p.bySource]
                          .sort((a, b) => b.patients - a.patients)
                          .map((row) => (
                            <TableRow key={row.source}>
                              <TableCell className="pl-4 font-medium">{words(row.source)}</TableCell>
                              <TableCell className={NUM}>{num(row.patients)}</TableCell>
                              <TableCell className={cn(NUM, "text-contrast-medium")}>{num(row.converted)}</TableCell>
                              <TableCell className="pr-4">
                                <Meter value={row.conversionRate} color="var(--viz-7)" />
                              </TableCell>
                            </TableRow>
                          ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </Panel>
              <Panel title="Top referrers" description="Patients who sent others your way" icon={TeethIcon} detailed tone="pink">
                {p.topReferrers.length === 0 ? (
                  <EmptyNote>No referrals in this range.</EmptyNote>
                ) : (
                  <ul className="-mx-2 flex flex-col">
                    {p.topReferrers.map((r) => (
                      <li key={r.patient.id}>
                        <Link
                          to={`${BASE}/patients/${r.patient.id}`}
                          className="flex items-center justify-between gap-3 rounded-lg px-2 py-2 outline-none transition-colors duration-150 hover:bg-contrast-higher/[0.04] active:bg-contrast-higher/[0.08] focus-visible:shadow-[inset_0_0_0_0.125rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.45)]"
                        >
                          <PersonCell name={patientName(r.patient)} sub={r.patient.phone} />
                          <span className="shrink-0 text-sm font-medium tabular-nums text-contrast-higher">
                            {r.referrals} <span className="font-normal text-contrast-medium">{r.referrals === 1 ? "referral" : "referrals"}</span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            </Grid>
          </div>
        );
      }}
    </Guard>
  );
}

// ---- Treatments ----------------------------------------------------------------------------

export function TreatmentsTab({ filters }: TabProps) {
  const treatments = useReport("treatments", filters);
  return (
    <Guard query={treatments} what="treatment analytics">
      {(t) => {
        const it = t.items;
        return (
          <div className={cn("flex flex-col gap-3 transition-opacity duration-300", treatments.isPlaceholderData && "opacity-60")}>
            <Grid className="grid-cols-2 lg:grid-cols-4">
              <StatTile label="Plans proposed" value={num(t.plans.created)} icon={ProsthesisIcon} detailed tone="teal" footer={`Avg ${rupees(t.plans.avgPlanValue)} each`} />
              <StatTile label="Plans accepted" value={pct(t.plans.acceptanceRate)} icon={DentalSurgeryIcon} detailed tone="green" footer="Of plans proposed" />
              <StatTile label="Value accepted" value={pct(it.valueAcceptanceRate)} icon={DentalCostIcon} detailed tone="green" footer={`${rupees(it.committedValue)} committed`} />
              <StatTile label="Work completed" value={rupees(t.completedWork.value)} icon={ToothDrillIcon} detailed footer={`${num(t.completedWork.items)} procedures`} />
            </Grid>

            <Grid className="lg:grid-cols-3">
              <Panel title="Where plan value went" description={`${rupees(it.totalValue)} proposed in this range`} icon={ProsthesisIcon} detailed tone="teal">
                <SegmentBar
                  parts={[
                    { key: "committed", label: "Accepted", value: Number(it.committedValue), color: "var(--viz-1)", display: rupees(it.committedValue) },
                    { key: "pending", label: "Awaiting", value: Number(it.pendingValue), color: "var(--viz-3)", display: rupees(it.pendingValue) },
                    { key: "lost", label: "Cancelled", value: Number(it.lostValue), color: "var(--viz-7)", display: rupees(it.lostValue) },
                  ]}
                  legend="grid"
                  empty="No plans proposed in this range."
                />
                <h3 className="mt-5 mb-2 text-xs font-semibold text-contrast-medium">Plans by status</h3>
                <BarList rows={entries(t.plans.byStatus).map((e) => ({ key: e.key, label: words(e.key), value: e.value, display: num(e.value) }))} color="var(--viz-3)" />
              </Panel>
              <Panel title="Work completed" description={`Value of procedures finished ${per(t.period)}`} icon={ToothDrillIcon} detailed className="lg:col-span-2">
                <Columns
                  data={points(t.completedWork.series, t.period, (row) => ({ value: Number(row.value) }))}
                  series={[moneySeries("value", "Completed")]}
                  tick={rupeesShort}
                  height={260}
                  empty="No procedures completed in this range."
                />
              </Panel>
            </Grid>

            <Grid className="lg:grid-cols-2">
              <Panel title="Top procedures" description="By value completed" icon={DentalSurgeryIcon} detailed tone="green">
                <BarList
                  rows={t.topProcedures.map((row) => ({
                    key: row.name,
                    label: row.name,
                    value: Number(row.value),
                    display: rupees(row.value),
                    hint: `×${row.count}`,
                  }))}
                  empty="No procedures completed in this range."
                />
              </Panel>
              <Panel title="Procedures by status" description="Every item on plans proposed in this range" icon={ProsthesisIcon} detailed tone="teal">
                <BarList
                  rows={Object.entries(it.byStatus ?? {})
                    .map(([status, s]) => ({
                      key: status,
                      label: words(status),
                      value: Number(s.value),
                      display: rupees(s.value),
                      hint: `×${s.count}`,
                    }))
                    .sort((a, b) => b.value - a.value)}
                  color="var(--viz-3)"
                />
              </Panel>
            </Grid>
          </div>
        );
      }}
    </Guard>
  );
}

// ---- Doctors ----------------------------------------------------------------------------------

export function DoctorsTab({ filters }: TabProps) {
  const doctors = useReport("doctors", filters);
  return (
    <Guard query={doctors} what="doctor analytics">
      {(d) => {
        const money = d.doctors.some((row) => row.producedValue != null);
        const rows = [...d.doctors].sort((a, b) => b.appointments - a.appointments);
        return (
          <Panel
            title="Doctors"
            description="Appointments, chair time and plans for each doctor"
            icon={DentistChairIcon}
            detailed
            tone="teal"
            stale={doctors.isPlaceholderData}
          >
            {rows.length === 0 ? (
              <EmptyNote>No doctor activity in this range.</EmptyNote>
            ) : (
              <div className="-mx-4 -mb-4 overflow-x-auto">
                <Table className="min-w-[56rem]">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-4">Doctor</TableHead>
                      <TableHead className={NUM}>Appointments</TableHead>
                      <TableHead className={NUM}>Completed</TableHead>
                      <TableHead className={NUM}>No-shows</TableHead>
                      <TableHead className="w-44">Chair utilisation</TableHead>
                      <TableHead className={NUM}>Plans</TableHead>
                      <TableHead className="w-40">Acceptance</TableHead>
                      {money ? <TableHead className={cn(NUM, "pr-4")}>Produced</TableHead> : null}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((row) => (
                      <TableRow key={row.doctor.id}>
                        <TableCell className="pl-4">
                          <PersonCell
                            name={doctorName(row.doctor.name)}
                            color={row.doctor.colorCode ?? "var(--viz-1)"}
                            sub={`${plural(row.workingDays, "day")} · ${plural(row.encounters, "visit")}`}
                          />
                        </TableCell>
                        <TableCell className={cn(NUM, "font-medium")}>{num(row.appointments)}</TableCell>
                        <TableCell className={NUM}>{num(row.completed)}</TableCell>
                        <TableCell className={cn(NUM, "text-contrast-medium")}>
                          {num(row.noShow)} <span className="text-xs">({pct(row.noShowRate)})</span>
                        </TableCell>
                        <TableCell>
                          <Meter value={row.utilizationPct} color="var(--viz-3)" />
                        </TableCell>
                        <TableCell className={NUM}>
                          {num(row.plansAccepted)}
                          <span className="text-contrast-medium"> / {num(row.plansCreated)}</span>
                        </TableCell>
                        <TableCell>
                          <Meter value={row.planAcceptanceRate} />
                        </TableCell>
                        {money ? (
                          <TableCell className={cn(NUM, "pr-4 font-semibold")}>
                            {rupees(row.producedValue)}
                            {row.completedItems != null ? (
                              <span className="block text-xs font-normal text-contrast-medium">{num(row.completedItems)} items</span>
                            ) : null}
                          </TableCell>
                        ) : null}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Panel>
        );
      }}
    </Guard>
  );
}

// ---- Lab -----------------------------------------------------------------------------------------

export function LabTab({ filters }: TabProps) {
  const lab = useReport("lab", filters);
  return (
    <Guard query={lab} what="lab analytics">
      {(l) => (
        <div className={cn("flex flex-col gap-3 transition-opacity duration-300", lab.isPlaceholderData && "opacity-60")}>
          <Grid className="grid-cols-2 lg:grid-cols-4">
            <StatTile label="Lab cases" value={num(l.totalCases)} icon={DentalCrownIcon} detailed tone="violet" footer={`${num(l.cancelled)} cancelled`} />
            <StatTile label="Turnaround" value={days(l.avgTurnaroundDays)} icon={ProsthesisIcon} detailed tone="teal" footer={`Sent to received, over ${num(l.measuredCases)} cases`} />
            <StatTile label="Back on time" value={pct(l.onTimePct)} icon={DentalScheduleIcon} detailed tone="green" footer="Received by the expected date" />
            {l.money ? (
              <StatTile label="Lab margin" value={rupees(l.money.grossMargin)} icon={DentalCostIcon} detailed tone="green" footer={`${pct(l.money.marginPct)} of ${rupees(l.money.charges)} charged`} />
            ) : null}
          </Grid>

          <Grid className="lg:grid-cols-3">
            <Panel title="Cases ordered" description={`Lab cases created ${per(l.period)}`} icon={DentalCrownIcon} detailed tone="violet" className="lg:col-span-2">
              <Columns
                data={points(l.series, l.period, (row) => ({ count: Number(row.count) }))}
                series={[countSeries("count", "Cases", "var(--viz-7)")]}
                tick={numShort}
                empty="No lab cases in this range."
              />
            </Panel>
            <Panel title="Where cases are" description="Status of cases created in this range" icon={ProsthesisIcon} detailed tone="teal">
              <SegmentBar
                parts={entries(l.byStatus).map((e) => ({
                  key: e.key,
                  label: LAB_STATUS[e.key as LabCaseStatus]?.label ?? words(e.key),
                  value: e.value,
                  color: LAB_STATUS[e.key as LabCaseStatus]?.color ?? "var(--viz-axis)",
                }))}
                empty="No lab cases in this range."
              />
              <h3 className="mt-5 mb-2 text-xs font-semibold text-contrast-medium">By work type</h3>
              <BarList
                rows={entries(l.byTreatmentType).map((e) => ({ key: e.key, label: treatmentTypeLabel(e.key as LabTreatmentType), value: e.value, display: num(e.value) }))}
                color="var(--viz-7)"
                limit={6}
              />
            </Panel>
          </Grid>

          <Panel title="Labs" description="Volume, turnaround and punctuality for each lab" icon={DentalCrownIcon} detailed tone="violet">
            {l.perLab.length === 0 ? (
              <EmptyNote>No lab cases in this range.</EmptyNote>
            ) : (
              <div className="-mx-4 -mb-4 overflow-x-auto">
                <Table className="min-w-[40rem]">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-4">Lab</TableHead>
                      <TableHead className={NUM}>Cases</TableHead>
                      <TableHead className={NUM}>Turnaround</TableHead>
                      <TableHead className="w-48">On time</TableHead>
                      {l.money ? <TableHead className={cn(NUM, "pr-4")}>Cost</TableHead> : null}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {[...l.perLab]
                      .sort((a, b) => b.cases - a.cases)
                      .map((row) => (
                        <TableRow key={row.lab?.id ?? "unassigned"}>
                          <TableCell className={cn("pl-4 font-medium", !row.lab && "text-contrast-medium italic")}>
                            {row.lab?.name ?? "Not yet assigned"}
                          </TableCell>
                          <TableCell className={NUM}>{num(row.cases)}</TableCell>
                          <TableCell className={cn(NUM, "text-contrast-medium")}>{days(row.avgTurnaroundDays)}</TableCell>
                          <TableCell>
                            <Meter value={row.onTimePct} color="var(--viz-3)" />
                          </TableCell>
                          {l.money ? <TableCell className={cn(NUM, "pr-4")}>{rupees(row.cost)}</TableCell> : null}
                        </TableRow>
                      ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Panel>
        </div>
      )}
    </Guard>
  );
}
