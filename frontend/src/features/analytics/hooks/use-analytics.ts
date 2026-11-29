import { keepPreviousData, useQuery, type UseQueryResult } from "@tanstack/react-query";

import { analyticsApi, type AnalyticsFilters } from "@/features/analytics/api/analytics-api";

export const analyticsKeys = {
  all: ["analytics"] as const,
  overview: () => ["analytics", "overview"] as const,
  myOverview: () => ["analytics", "my-overview"] as const,
  report: (name: string, filters?: AnalyticsFilters) => ["analytics", name, filters ?? {}] as const,
};

/** Today's snapshot. It's a live view, so it refreshes itself every minute while open. */
export function useOverview() {
  return useQuery({
    queryKey: analyticsKeys.overview(),
    queryFn: analyticsApi.overview,
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
}

/** A doctor's own day. Live like the clinic overview, so it refreshes every minute too. */
export function useMyOverview() {
  return useQuery({
    queryKey: analyticsKeys.myOverview(),
    queryFn: analyticsApi.myOverview,
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
}

type Report = Exclude<keyof typeof analyticsApi, "overview" | "myOverview" | "receivables">;
export type ReportData<K extends Report> = Awaited<ReturnType<(typeof analyticsApi)[K]>>;

/**
 * One analytics report for a range. The last result stays on screen while a new
 * range loads, so switching ranges dims the numbers rather than blanking them.
 */
export function useReport<K extends Report>(
  name: K,
  filters: AnalyticsFilters,
  enabled = true,
): UseQueryResult<ReportData<K>> {
  return useQuery<ReportData<K>>({
    queryKey: analyticsKeys.report(name, filters),
    queryFn: () => analyticsApi[name](filters) as Promise<ReportData<K>>,
    placeholderData: keepPreviousData,
    staleTime: 2 * 60_000,
    enabled,
  });
}

/** Dues are point-in-time: they ignore the range. */
export function useReceivables(enabled = true) {
  return useQuery({
    queryKey: analyticsKeys.report("receivables"),
    queryFn: analyticsApi.receivables,
    staleTime: 2 * 60_000,
    enabled,
  });
}
