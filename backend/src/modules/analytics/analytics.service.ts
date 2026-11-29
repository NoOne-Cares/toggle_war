import { AppointmentStatus, PlanItemStatus, TreatmentPlanStatus } from "@/generated/tenant-client";
import { AppError } from "@/middlewares/error-handler";
import {
  BucketedRange,
  DateRange,
  addCalendarDays,
  bucketKeys,
  calendarDaysBetween,
  calendarKey,
} from "@/lib/date-buckets";
import { CLINIC_ADMIN_ROLE, DEFAULT_ADMIN_ROLE, DOCTOR_ROLE } from "@/modules/auth/roles.constants";
import { appointmentService } from "@/modules/appointments/appointment.service";
import { localCalendarDateOf, localDateRangeToUtc, resolveRangeBounds } from "@/modules/appointments/appointment.util";
import { billingService, MoneyFlow } from "@/modules/billing/billing.service";
import { clinicalService } from "@/modules/clinical/clinical.service";
import { labService } from "@/modules/lab/lab.service";
import { patientService } from "@/modules/patients/patient.service";
import { treatmentService } from "@/modules/treatment/treatment.service";
import { userService } from "@/modules/user/user.service";
import { fillSeries, metric, minutesOfDay, pct, round2 } from "@/modules/analytics/analytics.util";
import { AnalyticsQuery } from "@/modules/analytics/analytics.validation";

// Orchestration only (CLAUDE.md rule #11): every number below comes from
// the owning module's exported aggregate functions, never from reading
// another module's tables directly. Nothing here is stored — all derived.

export interface Viewer {
  userId: string;
  roles: string[];
}

export interface AnalyticsScope {
  organizationId: string;
  doctorId?: string;
  isAdmin: boolean;
}

const ADMIN_ROLES = [DEFAULT_ADMIN_ROLE, CLINIC_ADMIN_ROLE];
const DEFAULT_RANGE_DAYS = 30;
const MAX_RANGE_DAYS = 366;
const MAX_DAILY_RANGE_DAYS = 92;
const MS_PER_DAY = 86_400_000;

// Admins see the whole org (optionally narrowed to one doctor). A Doctor-only
// caller is pinned to their own id whatever they ask for (rule #4); anyone
// else (Receptionist, Staff) gets no analytics at all.
function resolveScope(organizationId: string, viewer: Viewer, requestedDoctorId?: string): AnalyticsScope {
  if (viewer.roles.some((role) => ADMIN_ROLES.includes(role))) {
    return { organizationId, doctorId: requestedDoctorId, isAdmin: true };
  }
  if (viewer.roles.includes(DOCTOR_ROLE)) {
    return { organizationId, doctorId: viewer.userId, isAdmin: false };
  }
  throw new AppError("Insufficient permissions", 403);
}

interface Period extends BucketedRange {
  fromDate: Date;
  toDate: Date;
  days: number;
  openingTime: string;
  closingTime: string;
  previous: DateRange;
  previousFromDate: Date;
  previousToDate: Date;
}

async function resolvePeriod(organizationId: string, query: AnalyticsQuery): Promise<Period> {
  const { timezone, openingTime, closingTime } = await appointmentService.getScheduleSettings(organizationId);
  const toDate = query.to ?? localCalendarDateOf(new Date(), timezone);
  const fromDate = query.from ?? addCalendarDays(toDate, -(DEFAULT_RANGE_DAYS - 1));
  if (fromDate > toDate) {
    throw new AppError("`from` must be on or before `to`", 400);
  }

  const days = calendarDaysBetween(fromDate, toDate) + 1;
  if (days > MAX_RANGE_DAYS) {
    throw new AppError(`Date range cannot exceed ${MAX_RANGE_DAYS} days`, 400);
  }
  const granularity = query.granularity ?? (days <= 62 ? "day" : days <= 183 ? "week" : "month");
  if (granularity === "day" && days > MAX_DAILY_RANGE_DAYS) {
    throw new AppError(`Daily granularity is limited to ${MAX_DAILY_RANGE_DAYS} days; use week or month`, 400);
  }

  const previousToDate = addCalendarDays(fromDate, -1);
  const previousFromDate = addCalendarDays(fromDate, -days);
  return {
    ...localDateRangeToUtc(timezone, fromDate, toDate),
    granularity,
    timezone,
    fromDate,
    toDate,
    days,
    openingTime,
    closingTime,
    previous: localDateRangeToUtc(timezone, previousFromDate, previousToDate),
    previousFromDate,
    previousToDate,
  };
}

function describePeriod(period: Period) {
  return {
    from: calendarKey(period.fromDate),
    to: calendarKey(period.toDate),
    days: period.days,
    granularity: period.granularity,
    timezone: period.timezone,
    previous: { from: calendarKey(period.previousFromDate), to: calendarKey(period.previousToDate) },
  };
}

function seriesKeys(period: Period) {
  return bucketKeys(period.fromDate, period.toDate, period.granularity);
}

function sum<T>(rows: T[], pick: (row: T) => number): number {
  return rows.reduce((total, row) => total + pick(row), 0);
}

interface DoctorRef {
  id: string;
  name: string | null;
  colorCode: string | null;
}

async function doctorDirectory(organizationId: string): Promise<Map<string, DoctorRef>> {
  const doctors = await userService.findDoctorsInOrg(organizationId);
  return new Map(doctors.map((d) => [d.id, { id: d.id, name: d.displayName, colorCode: d.colorCode }]));
}

// Doctors no longer in the directory (removed staff) still show up by id.
function doctorRef(directory: Map<string, DoctorRef>, id: string): DoctorRef {
  return directory.get(id) ?? { id, name: null, colorCode: null };
}

function flowSummary(flow: MoneyFlow) {
  return { paid: round2(flow.paid), refunded: round2(flow.refunded), net: round2(flow.paid - flow.refunded) };
}

function methodRows(byMethod: Record<string, MoneyFlow>) {
  return Object.entries(byMethod)
    .map(([method, flow]) => ({ method, ...flowSummary(flow) }))
    .sort((a, b) => b.net - a.net);
}

// =====================================================================
// Receivables (shared by the overview, summary and receivables report)
// =====================================================================

const AGING_BUCKETS = [
  { label: "0-30", maxDays: 30 },
  { label: "31-60", maxDays: 60 },
  { label: "61-90", maxDays: 90 },
  { label: "90+", maxDays: Infinity },
];

function agingLabel(ageDays: number): string {
  return AGING_BUCKETS.find((bucket) => ageDays <= bucket.maxDays)!.label;
}

// Same formula as billingService.getBalance, for every patient at once.
// Aging is FIFO: payments settle the oldest charges first, so whatever is
// still owed is attributed to the newest charges.
async function computeReceivables(organizationId: string, asOf: Date) {
  const [treatmentCharges, labCharges, flows] = await Promise.all([
    treatmentService.billableCharges(organizationId),
    labService.billableCharges(organizationId),
    billingService.flowsByPatient(organizationId),
  ]);

  const chargesByPatient = new Map<string, { chargedAt: Date; amount: number }[]>();
  for (const charge of [...treatmentCharges, ...labCharges]) {
    const list = chargesByPatient.get(charge.patientId) ?? [];
    list.push(charge);
    chargesByPatient.set(charge.patientId, list);
  }

  const aging: Record<string, number> = Object.fromEntries(AGING_BUCKETS.map((b) => [b.label, 0]));
  const debtors: {
    patientId: string;
    charged: number;
    paid: number;
    refunded: number;
    balance: number;
    oldestUnpaidDays: number | null;
  }[] = [];
  let totalCredit = 0;
  let patientsInCredit = 0;

  for (const patientId of new Set([...chargesByPatient.keys(), ...flows.keys()])) {
    const charges = (chargesByPatient.get(patientId) ?? []).sort((a, b) => b.chargedAt.getTime() - a.chargedAt.getTime());
    const flow = flows.get(patientId) ?? { paid: 0, refunded: 0 };
    const charged = sum(charges, (c) => c.amount);
    const balance = round2(charged - flow.paid + flow.refunded);

    if (balance < 0) {
      totalCredit += -balance;
      patientsInCredit += 1;
      continue;
    }
    if (balance === 0) continue;

    let remaining = balance;
    let oldestUnpaidDays: number | null = null;
    for (const charge of charges) {
      if (remaining <= 0) break;
      const portion = Math.min(charge.amount, remaining);
      const ageDays = Math.max(0, Math.floor((asOf.getTime() - charge.chargedAt.getTime()) / MS_PER_DAY));
      aging[agingLabel(ageDays)] += portion;
      remaining -= portion;
      oldestUnpaidDays = ageDays;
    }
    // Refunds exceeding payments leave a balance with no charge to age against.
    if (remaining > 0) aging["0-30"] += remaining;

    debtors.push({
      patientId,
      charged: round2(charged),
      paid: round2(flow.paid),
      refunded: round2(flow.refunded),
      balance,
      oldestUnpaidDays,
    });
  }

  debtors.sort((a, b) => b.balance - a.balance);
  return {
    totalOutstanding: round2(sum(debtors, (d) => d.balance)),
    patientsWithDues: debtors.length,
    totalCredit: round2(totalCredit),
    patientsInCredit,
    aging: Object.fromEntries(Object.entries(aging).map(([label, value]) => [label, round2(value)])),
    debtors,
  };
}

// =====================================================================
// Overview — today's operational snapshot for Org/Clinic Admins
// =====================================================================

const PENDING_STATUSES: AppointmentStatus[] = ["requested", "confirmed", "checked_in"];
const NOT_IN_CHAIR_STATUSES: AppointmentStatus[] = ["cancelled", "rescheduled"];

async function overview(organizationId: string, now = new Date()) {
  const { timezone } = await appointmentService.getScheduleSettings(organizationId);
  const today = localCalendarDateOf(now, timezone);
  const todayRange = resolveRangeBounds(timezone, "day", today);

  const [
    appointments,
    doctors,
    collections,
    collectionsByMethod,
    receivables,
    lab,
    awaitingAcceptance,
    planCounts,
    newPatientsToday,
    encountersInProgress,
  ] = await Promise.all([
    appointmentService.findAllInOrg(organizationId, todayRange),
    doctorDirectory(organizationId),
    billingService.collectionTotals(organizationId, todayRange),
    billingService.collectionsByMethod(organizationId, todayRange),
    computeReceivables(organizationId, now),
    labService.attentionItems(organizationId, today),
    treatmentService.plansAwaitingAcceptance(organizationId),
    treatmentService.planStatusCounts(organizationId),
    patientService.countNew(organizationId, todayRange),
    clinicalService.countInProgressEncounters(organizationId),
  ]);

  // findAllInOrg's upper bound is inclusive; drop anything starting exactly at next midnight.
  const todays = appointments.filter((a) => a.startsAt < todayRange.to);
  const patients = await patientService.namesByIds(
    organizationId,
    todays.map((a) => a.patientId),
  );
  const describe = (a: (typeof todays)[number]) => ({
    id: a.id,
    startsAt: a.startsAt,
    endsAt: a.endsAt,
    status: a.status,
    appointmentType: a.appointmentType,
    patient: patients.get(a.patientId) ?? { id: a.patientId },
    doctor: doctorRef(doctors, a.doctorId),
  });

  const byStatus = Object.fromEntries(Object.values(AppointmentStatus).map((s) => [s, 0])) as Record<AppointmentStatus, number>;
  for (const a of todays) byStatus[a.status] += 1;
  const pending = todays.filter((a) => PENDING_STATUSES.includes(a.status));

  const doctorIds = [...new Set([...doctors.keys(), ...todays.map((a) => a.doctorId)])];
  const queues = doctorIds.map((doctorId) => {
    const mine = todays.filter((a) => a.doctorId === doctorId);
    const myPending = mine.filter((a) => PENDING_STATUSES.includes(a.status));
    const current = mine.find((a) => a.status === "in_consultation");
    const next = myPending[0];
    return {
      doctor: doctorRef(doctors, doctorId),
      booked: mine.filter((a) => !NOT_IN_CHAIR_STATUSES.includes(a.status)).length,
      completed: mine.filter((a) => a.status === "completed").length,
      waiting: mine.filter((a) => a.status === "checked_in").length,
      remaining: myPending.length,
      noShow: mine.filter((a) => a.status === "no_show").length,
      current: current ? describe(current) : null,
      next: next ? describe(next) : null,
      runningLateMinutes: next && next.startsAt < now ? Math.floor((now.getTime() - next.startsAt.getTime()) / 60_000) : 0,
    };
  });

  return {
    date: calendarKey(today),
    timezone,
    generatedAt: now,
    appointments: {
      total: todays.length,
      byStatus,
      remaining: pending.length,
      overdue: pending.filter((a) => a.startsAt < now).length,
      doctors: queues.sort((a, b) => b.booked - a.booked),
      upcoming: pending.filter((a) => a.startsAt >= now).slice(0, 5).map(describe),
    },
    collections: {
      today: { ...flowSummary(collections), transactions: collections.transactions },
      byMethod: methodRows(collectionsByMethod),
      outstanding: {
        total: receivables.totalOutstanding,
        patientsWithDues: receivables.patientsWithDues,
        totalCredit: receivables.totalCredit,
      },
    },
    lab,
    pipeline: {
      awaitingAcceptance,
      activePlans: planCounts.active ?? 0,
      newPatientsToday,
      encountersInProgress,
    },
  };
}

// =====================================================================
// My overview — a doctor's own day. Every query is pinned to `doctorId`
// (the caller), and nothing financial from the lab side is included: no lab
// cost, margin, vendor or lab payments, and no clinic collections or dues.
// =====================================================================

async function myOverview(organizationId: string, doctorId: string, now = new Date()) {
  const { timezone } = await appointmentService.getScheduleSettings(organizationId);
  const today = localCalendarDateOf(now, timezone);
  const todayRange = resolveRangeBounds(timezone, "day", today);
  const monthRange = resolveRangeBounds(timezone, "month", today);

  const [appointments, monthStatuses, monthEncounters, newPatientsThisMonth, lab, awaitingAcceptance, planCounts, encountersInProgress] =
    await Promise.all([
      appointmentService.findAllInOrg(organizationId, { ...todayRange, doctorId }),
      appointmentService.countBy(organizationId, "status", monthRange, doctorId),
      clinicalService.encounterCountsByDoctor(organizationId, monthRange, doctorId),
      patientService.countNew(organizationId, monthRange, doctorId),
      labService.doctorCaseOverview(organizationId, doctorId, today),
      treatmentService.plansAwaitingAcceptance(organizationId, 5, doctorId),
      treatmentService.planStatusCounts(organizationId, doctorId),
      clinicalService.countInProgressEncounters(organizationId, doctorId),
    ]);

  // findAllInOrg's upper bound is inclusive; drop anything starting exactly at next midnight.
  const todays = appointments.filter((a) => a.startsAt < todayRange.to);
  const patients = await patientService.namesByIds(
    organizationId,
    todays.map((a) => a.patientId),
  );
  const describe = (a: (typeof todays)[number]) => ({
    id: a.id,
    startsAt: a.startsAt,
    endsAt: a.endsAt,
    status: a.status,
    appointmentType: a.appointmentType,
    patient: patients.get(a.patientId) ?? { id: a.patientId },
  });

  const byStatus = Object.fromEntries(Object.values(AppointmentStatus).map((s) => [s, 0])) as Record<AppointmentStatus, number>;
  for (const a of todays) byStatus[a.status] += 1;
  const pending = todays.filter((a) => PENDING_STATUSES.includes(a.status));
  const current = todays.find((a) => a.status === "in_consultation");
  const next = pending[0];

  return {
    date: calendarKey(today),
    timezone,
    generatedAt: now,
    today: {
      total: todays.length,
      byStatus,
      completed: byStatus.completed,
      waiting: byStatus.checked_in,
      remaining: pending.length,
      overdue: pending.filter((a) => a.startsAt < now).length,
      current: current ? describe(current) : null,
      next: next ? describe(next) : null,
      runningLateMinutes: next && next.startsAt < now ? Math.floor((now.getTime() - next.startsAt.getTime()) / 60_000) : 0,
      schedule: todays.map(describe),
    },
    thisMonth: {
      completedAppointments: monthStatuses.completed ?? 0,
      noShows: monthStatuses.no_show ?? 0,
      encounters: monthEncounters.get(doctorId) ?? 0,
      newPatients: newPatientsThisMonth,
    },
    lab,
    pipeline: {
      awaitingAcceptance,
      activePlans: planCounts.active ?? 0,
      encountersInProgress,
    },
  };
}

// =====================================================================
// Analytics reports
// =====================================================================

type ItemTotals = Partial<Record<PlanItemStatus, { count: number; value: number }>>;
const COMMITTED_ITEM_STATUSES: PlanItemStatus[] = ["accepted", "in_progress", "completed"];

function itemValue(items: ItemTotals, statuses: PlanItemStatus[]) {
  return sum(statuses, (s) => items[s]?.value ?? 0);
}

async function kpiSnapshot(scope: AnalyticsScope, range: DateRange) {
  const { organizationId, doctorId, isAdmin } = scope;
  const [statuses, newPatients, funnel, visiting, collections, production] = await Promise.all([
    appointmentService.countBy(organizationId, "status", range, doctorId),
    patientService.countNew(organizationId, range, doctorId),
    treatmentService.planFunnel(organizationId, range, doctorId),
    appointmentService.visitingPatientStats(organizationId, range, doctorId),
    isAdmin ? billingService.collectionTotals(organizationId, range) : null,
    isAdmin ? treatmentService.completedWorkByDoctor(organizationId, range, doctorId) : null,
  ]);

  const completed = statuses.completed ?? 0;
  const noShow = statuses.no_show ?? 0;
  const total = Object.values(statuses).reduce((a, b) => a + b, 0);
  const allItemsValue = itemValue(funnel.itemsByStatus, Object.values(PlanItemStatus));

  const snapshot: Record<string, number | null> = {
    totalAppointments: total,
    completedAppointments: completed,
    noShowRate: pct(noShow, completed + noShow),
    cancellationRate: pct(statuses.cancelled ?? 0, total),
    newPatients,
    visitingPatients: visiting.visiting,
    planAcceptanceRate: pct(itemValue(funnel.itemsByStatus, COMMITTED_ITEM_STATUSES), allItemsValue),
  };
  if (collections && production) {
    const net = collections.paid - collections.refunded;
    snapshot.netCollections = round2(net);
    snapshot.producedValue = round2(sum(production, (row) => row.value));
    snapshot.avgCollectionPerVisitingPatient = visiting.visiting > 0 ? round2(net / visiting.visiting) : null;
  }
  return snapshot;
}

async function summary(scope: AnalyticsScope, period: Period) {
  const [current, previous, receivables] = await Promise.all([
    kpiSnapshot(scope, period),
    kpiSnapshot(scope, period.previous),
    scope.isAdmin ? computeReceivables(scope.organizationId, new Date()) : null,
  ]);
  return {
    period: describePeriod(period),
    doctorId: scope.doctorId ?? null,
    metrics: Object.fromEntries(Object.keys(current).map((key) => [key, metric(current[key], previous[key])])),
    ...(receivables && {
      outstanding: { total: receivables.totalOutstanding, patientsWithDues: receivables.patientsWithDues },
    }),
  };
}

/** Beta: the figures that moved most against the previous period. */
async function highlights(scope: AnalyticsScope, period: Period) {
  const { metrics, doctorId, period: described } = await summary(scope, period);
  const movers = Object.entries(metrics)
    .flatMap(([key, m]) => (m.changePct === null || m.changePct === 0 ? [] : [{ key, ...m, changePct: m.changePct }]))
    .sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct))
    .slice(0, 3);
  return { period: described, doctorId, movers };
}

// Admin-only (enforced on the route). Collections can't be attributed to a
// doctor, so they stay org-wide; production and lab figures honour doctorId.
async function revenue(scope: AnalyticsScope, period: Period) {
  const { organizationId, doctorId } = scope;
  const [totals, previousTotals, byMethod, series, production, productionSeries, labCases, labPaid, flows] =
    await Promise.all([
      billingService.collectionTotals(organizationId, period),
      billingService.collectionTotals(organizationId, period.previous),
      billingService.collectionsByMethod(organizationId, period),
      billingService.collectionsSeries(organizationId, period),
      treatmentService.completedWorkByDoctor(organizationId, period, doctorId),
      treatmentService.completedWorkSeries(organizationId, period, doctorId),
      labService.caseFacts(organizationId, period, doctorId),
      labService.labPaymentTotals(organizationId, period),
      billingService.flowsByPatient(organizationId, period),
    ]);

  const keys = seriesKeys(period);
  const net = totals.paid - totals.refunded;
  const billedLabCases = labCases.filter((c) => c.status !== "cancelled");
  const labCharges = sum(billedLabCases, (c) => c.patientCharge);
  const costedCases = billedLabCases.filter((c) => c.labCost !== null);
  const costedCharges = sum(costedCases, (c) => c.patientCharge);
  const labCosts = sum(costedCases, (c) => c.labCost!);
  const treatmentProduction = sum(production, (row) => row.value);

  const topPayers = [...flows.entries()]
    .map(([patientId, flow]) => ({ patientId, ...flowSummary(flow) }))
    .sort((a, b) => b.net - a.net)
    .slice(0, 10);
  const names = await patientService.namesByIds(
    organizationId,
    topPayers.map((p) => p.patientId),
  );

  return {
    period: describePeriod(period),
    collections: {
      ...flowSummary(totals),
      transactions: totals.transactions,
      previousNet: round2(previousTotals.paid - previousTotals.refunded),
      changePct: metric(round2(net), round2(previousTotals.paid - previousTotals.refunded)).changePct,
      series: fillSeries(
        keys,
        new Map(series.map((r) => [r.bucket, flowSummary(r)])),
        () => ({ paid: 0, refunded: 0, net: 0 }),
      ),
      byMethod: methodRows(byMethod),
    },
    production: {
      treatment: round2(treatmentProduction),
      lab: round2(labCharges),
      total: round2(treatmentProduction + labCharges),
      treatmentSeries: fillSeries(
        keys,
        new Map(productionSeries.map((r) => [r.bucket, { items: r.items, value: round2(r.value) }])),
        () => ({ items: 0, value: 0 }),
      ),
    },
    lab: {
      charges: round2(labCharges),
      costs: round2(labCosts),
      grossMargin: round2(costedCharges - labCosts),
      marginPct: pct(costedCharges - labCosts, costedCharges),
      casesWithoutCost: billedLabCases.length - costedCases.length,
      paidToLabs: round2(labPaid.paid - labPaid.refunded),
    },
    topPayingPatients: topPayers.map(({ patientId, ...flow }) => ({
      patient: names.get(patientId) ?? { id: patientId },
      ...flow,
    })),
  };
}

// Admin-only, point-in-time (ignores the date range).
async function receivablesReport(organizationId: string, limit = 20) {
  const asOf = new Date();
  const { debtors, ...totals } = await computeReceivables(organizationId, asOf);
  const top = debtors.slice(0, limit);
  const names = await patientService.namesByIds(
    organizationId,
    top.map((d) => d.patientId),
  );
  return {
    asOf,
    ...totals,
    topDebtors: top.map(({ patientId, ...rest }) => ({ patient: names.get(patientId) ?? { id: patientId }, ...rest })),
  };
}

async function appointmentsReport(scope: AnalyticsScope, period: Period) {
  const { organizationId, doctorId } = scope;
  const [byStatus, bySource, byType, series, doctorStats, heatmap, visiting] = await Promise.all([
    appointmentService.countBy(organizationId, "status", period, doctorId),
    appointmentService.countBy(organizationId, "source", period, doctorId),
    appointmentService.countBy(organizationId, "appointmentType", period, doctorId),
    appointmentService.statusSeries(organizationId, period, doctorId),
    appointmentService.doctorStats(organizationId, period, period.timezone, doctorId),
    appointmentService.heatmap(organizationId, period, period.timezone, doctorId),
    appointmentService.visitingPatientStats(organizationId, period, doctorId),
  ]);

  const statuses = Object.values(AppointmentStatus);
  const emptyCounts = () => ({ total: 0, ...Object.fromEntries(statuses.map((s) => [s, 0])) }) as Record<string, number>;
  const perBucket = new Map<string, Record<string, number>>();
  for (const row of series) {
    const counts = perBucket.get(row.bucket) ?? emptyCounts();
    counts[row.status] += row.count;
    counts.total += row.count;
    perBucket.set(row.bucket, counts);
  }

  const total = Object.values(byStatus).reduce((a, b) => a + b, 0);
  const completed = byStatus.completed ?? 0;
  const noShow = byStatus.no_show ?? 0;
  const openMinutesPerDay = minutesOfDay(period.closingTime) - minutesOfDay(period.openingTime);
  const bookedMinutes = sum(doctorStats, (d) => d.bookedMinutes);
  const capacityMinutes = openMinutesPerDay > 0 ? sum(doctorStats, (d) => d.workingDays) * openMinutesPerDay : 0;

  return {
    period: describePeriod(period),
    total,
    byStatus: { ...Object.fromEntries(statuses.map((s) => [s, 0])), ...byStatus },
    rates: {
      completionRate: pct(completed, total),
      noShowRate: pct(noShow, completed + noShow),
      cancellationRate: pct(byStatus.cancelled ?? 0, total),
    },
    series: fillSeries(seriesKeys(period), perBucket, emptyCounts),
    bySource,
    byType,
    heatmap: heatmap.sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.hour - b.hour),
    utilization: {
      openingTime: period.openingTime,
      closingTime: period.closingTime,
      bookedMinutes: Math.round(bookedMinutes),
      capacityMinutes,
      utilizationPct: pct(bookedMinutes, capacityMinutes),
    },
    visitingPatients: {
      total: visiting.visiting,
      returning: visiting.returning,
      new: visiting.visiting - visiting.returning,
    },
  };
}

async function patientsReport(scope: AnalyticsScope, period: Period) {
  const { organizationId, doctorId } = scope;
  const [stats, series, previousNew, visiting] = await Promise.all([
    patientService.newPatientStats(organizationId, period, doctorId),
    patientService.newPatientSeries(organizationId, period, doctorId),
    patientService.countNew(organizationId, period.previous, doctorId),
    appointmentService.visitingPatientStats(organizationId, period, doctorId),
  ]);

  return {
    period: describePeriod(period),
    newPatients: metric(stats.total, previousNew),
    series: fillSeries(
      seriesKeys(period),
      new Map(series.map((r) => [r.bucket, { count: r.count }])),
      () => ({ count: 0 }),
    ),
    conversion: { converted: stats.converted, conversionRate: pct(stats.converted, stats.total) },
    bySource: stats.bySource
      .map((row) => ({ ...row, conversionRate: pct(row.converted, row.patients) }))
      .sort((a, b) => b.patients - a.patients),
    byGender: stats.byGender,
    byAgeBand: stats.byAgeBand,
    topReferrers: stats.topReferrers,
    visitingPatients: {
      total: visiting.visiting,
      returning: visiting.returning,
      new: visiting.visiting - visiting.returning,
      retentionRate: pct(visiting.returning, visiting.visiting),
    },
  };
}

async function treatmentsReport(scope: AnalyticsScope, period: Period) {
  const { organizationId, doctorId } = scope;
  const [funnel, topProcedures, work, workSeries] = await Promise.all([
    treatmentService.planFunnel(organizationId, period, doctorId),
    treatmentService.topProcedures(organizationId, period, doctorId),
    treatmentService.completedWorkByDoctor(organizationId, period, doctorId),
    treatmentService.completedWorkSeries(organizationId, period, doctorId),
  ]);

  const items = funnel.itemsByStatus;
  const plansCreated = Object.values(funnel.plansByStatus).reduce((a, b) => a + b, 0);
  const totalValue = itemValue(items, Object.values(PlanItemStatus));
  const committedValue = itemValue(items, COMMITTED_ITEM_STATUSES);
  const lostValue = itemValue(items, ["cancelled"]);
  const plansAccepted = (funnel.plansByStatus.active ?? 0) + (funnel.plansByStatus.completed ?? 0);

  return {
    period: describePeriod(period),
    plans: {
      created: plansCreated,
      byStatus: {
        ...Object.fromEntries(Object.values(TreatmentPlanStatus).map((s) => [s, 0])),
        ...funnel.plansByStatus,
      },
      acceptanceRate: pct(plansAccepted, plansCreated),
      avgPlanValue: plansCreated > 0 ? round2((totalValue - lostValue) / plansCreated) : null,
    },
    items: {
      byStatus: Object.fromEntries(
        Object.values(PlanItemStatus).map((s) => [s, { count: items[s]?.count ?? 0, value: round2(items[s]?.value ?? 0) }]),
      ),
      totalValue: round2(totalValue),
      committedValue: round2(committedValue),
      pendingValue: round2(itemValue(items, ["proposed"])),
      lostValue: round2(lostValue),
      valueAcceptanceRate: pct(committedValue, totalValue),
    },
    completedWork: {
      items: sum(work, (r) => r.items),
      value: round2(sum(work, (r) => r.value)),
      series: fillSeries(
        seriesKeys(period),
        new Map(workSeries.map((r) => [r.bucket, { items: r.items, value: round2(r.value) }])),
        () => ({ items: 0, value: 0 }),
      ),
    },
    topProcedures: topProcedures.map((p) => ({ ...p, value: round2(p.value) })),
  };
}

async function doctorsReport(scope: AnalyticsScope, period: Period) {
  const { organizationId, doctorId, isAdmin } = scope;
  const [directory, appointmentStats, encounters, plans, work] = await Promise.all([
    doctorDirectory(organizationId),
    appointmentService.doctorStats(organizationId, period, period.timezone, doctorId),
    clinicalService.encounterCountsByDoctor(organizationId, period, doctorId),
    treatmentService.plansByDoctor(organizationId, period, doctorId),
    isAdmin ? treatmentService.completedWorkByDoctor(organizationId, period, doctorId) : Promise.resolve([]),
  ]);

  const openMinutesPerDay = minutesOfDay(period.closingTime) - minutesOfDay(period.openingTime);
  const ids = doctorId
    ? [doctorId]
    : [...new Set([...directory.keys(), ...appointmentStats.map((s) => s.doctorId), ...plans.map((p) => p.doctorId)])];

  const rows = ids.map((id) => {
    const stats = appointmentStats.find((s) => s.doctorId === id);
    const planStats = plans.find((p) => p.doctorId === id);
    const workStats = work.find((w) => w.doctorId === id);
    const capacity = openMinutesPerDay > 0 ? (stats?.workingDays ?? 0) * openMinutesPerDay : 0;
    return {
      doctor: doctorRef(directory, id),
      appointments: stats?.total ?? 0,
      completed: stats?.completed ?? 0,
      noShow: stats?.noShow ?? 0,
      cancelled: stats?.cancelled ?? 0,
      noShowRate: pct(stats?.noShow ?? 0, (stats?.completed ?? 0) + (stats?.noShow ?? 0)),
      encounters: encounters.get(id) ?? 0,
      workingDays: stats?.workingDays ?? 0,
      bookedMinutes: Math.round(stats?.bookedMinutes ?? 0),
      utilizationPct: pct(stats?.bookedMinutes ?? 0, capacity),
      plansCreated: planStats?.created ?? 0,
      plansAccepted: planStats?.accepted ?? 0,
      planAcceptanceRate: pct(planStats?.accepted ?? 0, planStats?.created ?? 0),
      ...(isAdmin && {
        completedItems: workStats?.items ?? 0,
        producedValue: round2(workStats?.value ?? 0),
      }),
    };
  });

  return {
    period: describePeriod(period),
    doctors: rows.sort((a, b) => b.completed - a.completed || b.appointments - a.appointments),
  };
}

async function labReport(scope: AnalyticsScope, period: Period) {
  const { organizationId, doctorId, isAdmin } = scope;
  const [facts, series] = await Promise.all([
    labService.caseFacts(organizationId, period, doctorId),
    labService.caseSeries(organizationId, period, doctorId),
  ]);

  const tally = (keys: string[]) => keys.reduce<Record<string, number>>((acc, k) => ({ ...acc, [k]: (acc[k] ?? 0) + 1 }), {});
  const active = facts.filter((c) => c.status !== "cancelled");
  const turnaroundDays = (c: (typeof facts)[number]) =>
    c.sentAt && c.receivedAt ? (c.receivedAt.getTime() - c.sentAt.getTime()) / MS_PER_DAY : null;
  const isOnTime = (c: (typeof facts)[number]) =>
    c.receivedAt && c.expectedReturnDate ? localCalendarDateOf(c.receivedAt, period.timezone) <= c.expectedReturnDate : null;

  const turnaroundStats = (cases: typeof facts) => {
    const durations = cases.map(turnaroundDays).filter((d): d is number => d !== null);
    const punctuality = cases.map(isOnTime).filter((v): v is boolean => v !== null);
    return {
      measuredCases: durations.length,
      avgTurnaroundDays: durations.length > 0 ? Math.round((sum(durations, (d) => d) / durations.length) * 10) / 10 : null,
      onTimePct: pct(punctuality.filter(Boolean).length, punctuality.length),
    };
  };

  const byLab = new Map<string, typeof facts>();
  for (const c of active) {
    const key = c.labId ?? "unassigned";
    byLab.set(key, [...(byLab.get(key) ?? []), c]);
  }

  const costed = active.filter((c) => c.labCost !== null);
  const costedCharges = sum(costed, (c) => c.patientCharge);
  const costs = sum(costed, (c) => c.labCost!);

  return {
    period: describePeriod(period),
    totalCases: facts.length,
    cancelled: facts.length - active.length,
    byStatus: tally(facts.map((c) => c.status)),
    byTreatmentType: tally(active.map((c) => c.treatmentType)),
    series: fillSeries(
      seriesKeys(period),
      new Map(series.map((r) => [r.bucket, { count: r.count }])),
      () => ({ count: 0 }),
    ),
    ...turnaroundStats(active),
    perLab: [...byLab.entries()]
      .map(([labId, cases]) => ({
        lab: labId === "unassigned" ? null : { id: labId, name: cases[0].labName },
        cases: cases.length,
        ...turnaroundStats(cases),
        ...(isAdmin && { cost: round2(sum(cases, (c) => c.labCost ?? 0)) }),
      }))
      .sort((a, b) => b.cases - a.cases),
    ...(isAdmin && {
      money: {
        charges: round2(sum(active, (c) => c.patientCharge)),
        costs: round2(costs),
        grossMargin: round2(costedCharges - costs),
        marginPct: pct(costedCharges - costs, costedCharges),
      },
    }),
  };
}

export const analyticsService = {
  resolveScope,
  resolvePeriod,
  overview,
  myOverview,
  summary,
  highlights,
  revenue,
  receivables: receivablesReport,
  appointments: appointmentsReport,
  patients: patientsReport,
  treatments: treatmentsReport,
  doctors: doctorsReport,
  lab: labReport,
};
