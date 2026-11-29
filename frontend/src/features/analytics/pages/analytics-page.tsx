import { format, subDays } from "date-fns";
import { AnimatePresence, motion } from "framer-motion";
import { useMemo, type ComponentType } from "react";
import { useSearchParams } from "react-router-dom";

import type { AnalyticsFilters } from "@/features/analytics/api/analytics-api";
import {
  AppointmentsTab,
  DoctorsTab,
  DuesTab,
  LabTab,
  PatientsTab,
  RevenueTab,
  SummaryTab,
  TreatmentsTab,
  type TabProps,
} from "@/features/analytics/components/analytics-tabs";
import { HighlightsTab } from "@/features/analytics/components/highlights-tab";
import { useReport } from "@/features/analytics/hooks/use-analytics";
import { doctorName, rangeLabel } from "@/features/analytics/lib/format";
import { Page } from "@/features/dashboard/components/page";
import { useTenantFlag } from "@/lib/tenant-flags/react";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

const RANGES = [
  { value: "7d", label: "7D", days: 7, name: "Last 7 days" },
  { value: "30d", label: "30D", days: 30, name: "Last 30 days" },
  { value: "90d", label: "90D", days: 90, name: "Last 90 days" },
  { value: "12m", label: "12M", days: 365, name: "Last 12 months" },
] as const;

const TABS: { value: string; label: string; Component: ComponentType<TabProps> }[] = [
  { value: "summary", label: "Summary", Component: SummaryTab },
  { value: "revenue", label: "Revenue", Component: RevenueTab },
  { value: "dues", label: "Dues", Component: DuesTab },
  { value: "appointments", label: "Appointments", Component: AppointmentsTab },
  { value: "patients", label: "Patients", Component: PatientsTab },
  { value: "treatments", label: "Treatments", Component: TreatmentsTab },
  { value: "doctors", label: "Doctors", Component: DoctorsTab },
  { value: "lab", label: "Lab", Component: LabTab },
];

// Shown only to clinics with the Flagsmith flag; the API enforces the same flag.
const HIGHLIGHTS_TAB = { value: "highlights", label: "Highlights (beta)", Component: HighlightsTab };

const ALL = "all";
const ymd = (d: Date) => format(d, "yyyy-MM-dd");

/**
 * How the clinic is doing over a period: money in and owed, appointments, patients,
 * treatment plans, each doctor and the labs, each compared with the period before.
 * Range, doctor and tab live in the URL, so a link or a reload keeps the view.
 */
export default function AnalyticsPage() {
  const [params, setParams] = useSearchParams();
  const set = (patch: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) {
          if (v) next.set(k, v);
          else next.delete(k);
        }
        return next;
      },
      { replace: true },
    );

  const range = RANGES.find((r) => r.value === params.get("range")) ?? RANGES[1];
  const showHighlights = useTenantFlag("analytics_v2_beta");
  const tabs = showHighlights ? [...TABS, HIGHLIGHTS_TAB] : TABS;
  const tab = tabs.find((t) => t.value === params.get("tab")) ?? tabs[0];
  const doctorId = params.get("doctor") ?? undefined;

  // "Today" is the browser's date; the server reads it in the clinic's timezone.
  const today = ymd(new Date());
  const base = useMemo<AnalyticsFilters>(
    () => ({ from: ymd(subDays(new Date(`${today}T00:00:00`), range.days - 1)), to: today }),
    [today, range.days],
  );
  const filters = useMemo<AnalyticsFilters>(() => ({ ...base, doctorId }), [base, doctorId]);

  // The doctor list comes from the doctors report for the same range, unfiltered.
  const doctors = useReport("doctors", base);
  const doctorOptions = (doctors.data?.doctors ?? [])
    .map((row) => ({ id: row.doctor.id, name: doctorName(row.doctor.name), color: row.doctor.colorCode }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const pointInTime = tab.value === "dues";

  const period = doctors.data?.period;
  const description = period
    ? `${rangeLabel(period.from, period.to)} · compared with ${rangeLabel(period.previous.from, period.previous.to)}`
    : `${range.name}, compared with the ${range.days} days before`;

  const { Component } = tab;

  return (
    <Page
      title="Analytics"
      description={pointInTime ? "Balances as they stand right now" : description}
      actions={
        <>
          <Select
            value={doctorId ?? ALL}
            onValueChange={(v) => set({ doctor: v === ALL ? null : v })}
            disabled={pointInTime || tab.value === "doctors"}
          >
            <SelectTrigger aria-label="Doctor" className="h-9 w-44 max-w-full">
              <SelectValue placeholder="All doctors" />
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              <SelectItem value={ALL}>All doctors</SelectItem>
              {doctorOptions.map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  <span className="flex items-center gap-2">
                    <span
                      className="size-2 rounded-full"
                      style={{ backgroundColor: d.color ?? "var(--viz-1)" }}
                      aria-hidden
                    />
                    {d.name}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Tabs value={range.value} onValueChange={(v) => set({ range: v === "30d" ? null : v })} className="gap-0">
            <TabsList aria-label="Date range" className="h-9" title={pointInTime ? "Dues don't depend on the range" : undefined}>
              {RANGES.map((r) => (
                <TabsTrigger key={r.value} value={r.value} disabled={pointInTime} aria-label={r.name} className="px-2.5">
                  {r.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </>
      }
    >
      <div className="-mx-1 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <Tabs value={tab.value} onValueChange={(v) => set({ tab: v === "summary" ? null : v })} className="gap-0">
          <TabsList aria-label="Report">
            {tabs.map((t) => (
              <TabsTrigger key={t.value} value={t.value}>
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      {doctorId && !pointInTime && tab.value !== "doctors" ? (
        <p className="-mt-1 px-1 text-xs text-contrast-medium">
          Showing {doctorOptions.find((d) => d.id === doctorId)?.name ?? "one doctor"}'s work.
          {tab.value === "revenue" || tab.value === "summary"
            ? " Collections are always clinic-wide, since payments aren't tied to a doctor."
            : ""}
        </p>
      ) : null}

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={tab.value}
          className="pb-4"
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ opacity: { duration: 0.16 }, y: { type: "spring", bounce: 0, duration: 0.35 } }}
        >
          <Component filters={filters} />
        </motion.div>
      </AnimatePresence>
    </Page>
  );
}
