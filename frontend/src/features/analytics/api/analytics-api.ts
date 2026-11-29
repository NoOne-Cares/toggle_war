import { api } from "@/lib/axios";

// The Dashboard and Analytics modules (openapi tags "Dashboard" / "Analytics").
// Every figure is derived on the server at read time; "today" and date ranges are
// in the organization's timezone.

export type Granularity = "day" | "week" | "month";

export type AnalyticsFilters = {
  from?: string;
  to?: string;
  granularity?: Granularity;
  doctorId?: string;
};

export type PatientRef = { id: string; firstName: string; lastName: string; phone?: string };
export type DoctorRef = { id: string; name: string | null; colorCode: string | null };
export type PersonRef = { id: string; firstName: string; lastName: string };

export type AnalyticsPeriod = {
  from: string;
  to: string;
  days: number;
  granularity: Granularity;
  timezone: string;
  previous: { from: string; to: string };
};

/** A figure for the range, the equal-length range before it, and the change between them. */
export type Metric = {
  value: number | null;
  previous: number | null;
  delta: number | null;
  /** Relative change in percent; null when previous is 0 or unavailable. */
  changePct: number | null;
};

export type PaymentMethod = "cash" | "card" | "upi" | "bank_transfer" | "insurance" | "other";
export type MoneyFlow = { paid: number; refunded: number; net: number };

// ---- GET /dashboard/overview ---------------------------------------------

export type OverviewAppointment = {
  id: string;
  startsAt: string;
  endsAt: string;
  status: string;
  appointmentType: string | null;
  patient: PatientRef;
  doctor: DoctorRef;
};

export type DoctorQueue = {
  doctor: DoctorRef;
  booked: number;
  completed: number;
  waiting: number;
  remaining: number;
  noShow: number;
  current: OverviewAppointment | null;
  next: OverviewAppointment | null;
  runningLateMinutes: number;
};

export type OverviewLabCase = {
  id: string;
  caseNumber: string;
  status: string;
  priority: "normal" | "urgent" | "same_day";
  expectedReturnDate: string | null;
  createdAt: string;
  patient: PatientRef;
  doctor: PersonRef;
  lab: { id: string; name: string } | null;
  labItem: { name: string };
};

export type OverviewLabBucket = { count: number; cases: OverviewLabCase[] };

export type DashboardOverview = {
  date: string;
  timezone: string;
  generatedAt: string;
  appointments: {
    total: number;
    byStatus: Record<string, number>;
    remaining: number;
    overdue: number;
    doctors: DoctorQueue[];
    upcoming: OverviewAppointment[];
  };
  collections: {
    today: MoneyFlow & { transactions: number };
    byMethod: (MoneyFlow & { method: PaymentMethod })[];
    outstanding: { total: number; patientsWithDues: number; totalCredit: number };
  };
  lab: {
    unassigned: OverviewLabBucket;
    overdue: OverviewLabBucket;
    readyForPickup: OverviewLabBucket;
    awaitingDelivery: OverviewLabBucket;
    urgent: OverviewLabBucket;
  };
  pipeline: {
    awaitingAcceptance: {
      count: number;
      value: number;
      oldest: {
        id: string;
        createdAt: string;
        value: number;
        patient: PatientRef;
        createdBy: PersonRef;
      }[];
    };
    activePlans: number;
    newPatientsToday: number;
    encountersInProgress: number;
  };
};

// ---- GET /dashboard/my-overview --------------------------------------------
// The signed-in doctor's own day. Nothing financial from the clinic or lab side:
// lab cases carry no lab, cost or charge.

export type DoctorOverviewAppointment = Omit<OverviewAppointment, "doctor">;

export type DoctorLabCase = {
  id: string;
  caseNumber: string;
  status: string;
  priority: "normal" | "urgent" | "same_day";
  toothNumbers: string[];
  quantity: number;
  expectedReturnDate: string | null;
  createdAt: string;
  patient: PatientRef;
  labItem: { name: string };
};

export type DoctorLabBucket = { count: number; cases: DoctorLabCase[] };

export type DoctorOverview = {
  date: string;
  timezone: string;
  generatedAt: string;
  today: {
    total: number;
    byStatus: Record<string, number>;
    completed: number;
    /** Checked in and waiting. */
    waiting: number;
    remaining: number;
    overdue: number;
    current: DoctorOverviewAppointment | null;
    next: DoctorOverviewAppointment | null;
    runningLateMinutes: number;
    /** Every appointment today, in start order. */
    schedule: DoctorOverviewAppointment[];
  };
  thisMonth: {
    completedAppointments: number;
    noShows: number;
    encounters: number;
    newPatients: number;
  };
  lab: {
    open: number;
    withLab: DoctorLabBucket;
    overdue: DoctorLabBucket;
    readyForPickup: DoctorLabBucket;
    awaitingDelivery: DoctorLabBucket;
    urgent: DoctorLabBucket;
  };
  pipeline: {
    awaitingAcceptance: {
      count: number;
      value: number;
      oldest: { id: string; createdAt: string; value: number; patient: PatientRef }[];
    };
    activePlans: number;
    encountersInProgress: number;
  };
};

// ---- GET /analytics/* ------------------------------------------------------

export type SummaryMetricKey =
  | "totalAppointments"
  | "completedAppointments"
  | "noShowRate"
  | "cancellationRate"
  | "newPatients"
  | "visitingPatients"
  | "planAcceptanceRate"
  | "netCollections"
  | "producedValue"
  | "avgCollectionPerVisitingPatient";

export type AnalyticsSummary = {
  period: AnalyticsPeriod;
  doctorId: string | null;
  /** Money metrics are present for admins only. */
  metrics: Partial<Record<SummaryMetricKey, Metric>>;
  outstanding?: { total: number; patientsWithDues: number };
};

/** Beta: the figures that moved most against the previous period. */
export type AnalyticsHighlights = {
  period: AnalyticsPeriod;
  doctorId: string | null;
  movers: { key: SummaryMetricKey; value: number; previous: number; delta: number; changePct: number }[];
};

export type RevenueReport = {
  period: AnalyticsPeriod;
  collections: MoneyFlow & {
    transactions: number;
    previousNet: number;
    changePct: number | null;
    series: (MoneyFlow & { bucket: string })[];
    byMethod: (MoneyFlow & { method: PaymentMethod })[];
  };
  production: {
    treatment: number;
    lab: number;
    total: number;
    treatmentSeries: { bucket: string; items: number; value: number }[];
  };
  lab: {
    charges: number;
    costs: number;
    grossMargin: number;
    marginPct: number | null;
    casesWithoutCost: number;
    paidToLabs: number;
  };
  topPayingPatients: (MoneyFlow & { patient: PatientRef })[];
};

export type AgingBucket = "0-30" | "31-60" | "61-90" | "90+";

export type Receivables = {
  asOf: string;
  totalOutstanding: number;
  patientsWithDues: number;
  totalCredit: number;
  patientsInCredit: number;
  aging: Record<AgingBucket, number>;
  topDebtors: {
    patient: PatientRef;
    charged: number;
    paid: number;
    refunded: number;
    balance: number;
    oldestUnpaidDays: number | null;
  }[];
};

export type VisitingPatients = { total: number; returning: number; new: number };

export type AppointmentAnalytics = {
  period: AnalyticsPeriod;
  total: number;
  byStatus: Record<string, number>;
  rates: {
    completionRate: number | null;
    noShowRate: number | null;
    cancellationRate: number | null;
  };
  /** bucket, total, and one count per appointment status. */
  series: ({ bucket: string; total: number } & Record<string, number | string>)[];
  bySource: Record<string, number>;
  byType: Record<string, number>;
  heatmap: { dayOfWeek: number; hour: number; count: number }[];
  utilization: {
    openingTime: string;
    closingTime: string;
    bookedMinutes: number;
    capacityMinutes: number;
    utilizationPct: number | null;
  };
  visitingPatients: VisitingPatients;
};

export type PatientAnalytics = {
  period: AnalyticsPeriod;
  newPatients: Metric;
  series: { bucket: string; count: number }[];
  conversion: { converted: number; conversionRate: number | null };
  bySource: { source: string; patients: number; converted: number; conversionRate: number | null }[];
  byGender: Record<string, number>;
  byAgeBand: Record<string, number>;
  topReferrers: { patient: PatientRef; referrals: number }[];
  visitingPatients: VisitingPatients & { retentionRate: number | null };
};

export type TreatmentAnalytics = {
  period: AnalyticsPeriod;
  plans: {
    created: number;
    byStatus: Record<string, number>;
    acceptanceRate: number | null;
    avgPlanValue: number | null;
  };
  items: {
    byStatus: Record<string, { count: number; value: number }>;
    totalValue: number;
    committedValue: number;
    pendingValue: number;
    lostValue: number;
    valueAcceptanceRate: number | null;
  };
  completedWork: {
    items: number;
    value: number;
    series: { bucket: string; items: number; value: number }[];
  };
  topProcedures: { name: string; count: number; value: number }[];
};

export type DoctorRow = {
  doctor: DoctorRef;
  appointments: number;
  completed: number;
  noShow: number;
  cancelled: number;
  noShowRate: number | null;
  encounters: number;
  workingDays: number;
  bookedMinutes: number;
  utilizationPct: number | null;
  plansCreated: number;
  plansAccepted: number;
  planAcceptanceRate: number | null;
  /** Admins only. */
  completedItems?: number;
  /** Admins only. */
  producedValue?: number;
};

export type DoctorAnalytics = { period: AnalyticsPeriod; doctors: DoctorRow[] };

export type LabAnalytics = {
  period: AnalyticsPeriod;
  totalCases: number;
  cancelled: number;
  byStatus: Record<string, number>;
  byTreatmentType: Record<string, number>;
  series: { bucket: string; count: number }[];
  measuredCases: number;
  avgTurnaroundDays: number | null;
  onTimePct: number | null;
  perLab: {
    /** null for cases not yet assigned to a lab. */
    lab: { id: string; name: string } | null;
    cases: number;
    measuredCases: number;
    avgTurnaroundDays: number | null;
    onTimePct: number | null;
    /** Admins only. */
    cost?: number;
  }[];
  /** Admins only. */
  money?: { charges: number; costs: number; grossMargin: number; marginPct: number | null };
};

type Envelope<T> = { data: T };
const unwrap = <T>(res: { data: Envelope<T> }) => res.data.data;

const get = <T>(url: string, params?: AnalyticsFilters) =>
  api.get<Envelope<T>>(url, { params }).then(unwrap);

export const analyticsApi = {
  overview: () => get<DashboardOverview>("/dashboard/overview"),
  myOverview: () => get<DoctorOverview>("/dashboard/my-overview"),
  // Same data as summary/revenue below, but on every plan: the overview's
  // 30-day trend card must not depend on the Pro+ /analytics routes.
  overviewSummary: (f: AnalyticsFilters) => get<AnalyticsSummary>("/dashboard/summary", f),
  overviewRevenue: (f: AnalyticsFilters) => get<RevenueReport>("/dashboard/revenue", f),
  summary: (f: AnalyticsFilters) => get<AnalyticsSummary>("/analytics/summary", f),
  highlights: (f: AnalyticsFilters) => get<AnalyticsHighlights>("/analytics/highlights", f),
  revenue: (f: AnalyticsFilters) => get<RevenueReport>("/analytics/revenue", f),
  receivables: () => get<Receivables>("/analytics/receivables"),
  appointments: (f: AnalyticsFilters) => get<AppointmentAnalytics>("/analytics/appointments", f),
  patients: (f: AnalyticsFilters) => get<PatientAnalytics>("/analytics/patients", f),
  treatments: (f: AnalyticsFilters) => get<TreatmentAnalytics>("/analytics/treatments", f),
  doctors: (f: AnalyticsFilters) => get<DoctorAnalytics>("/analytics/doctors", f),
  lab: (f: AnalyticsFilters) => get<LabAnalytics>("/analytics/lab", f),
};
