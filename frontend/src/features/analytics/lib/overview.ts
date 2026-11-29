import { format, subDays } from "date-fns";
import { useMemo } from "react";

import type { AnalyticsFilters } from "@/features/analytics/api/analytics-api";

import { words } from "@/features/analytics/lib/format";
import type { AppointmentType } from "@/features/appointments/api/appointments-api";
import { TYPE_LABELS } from "@/features/appointments/lib/appointments";

// Small pieces shared by the clinic overview and a doctor's own overview.

export const clock = (iso: string) => format(new Date(iso), "h:mm a");

export const typeLabel = (t: string | null) =>
  t ? (TYPE_LABELS[t as AppointmentType] ?? words(t)) : "Appointment";

export function greeting(date = new Date()) {
  const h = date.getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

// One row style for every tappable list row on the page, so lists line up and
// respond the same way: highlight on press, a ring for the keyboard.
export const ROW =
  "flex w-full min-w-0 items-center gap-3 rounded-lg px-2 py-1.5 text-left outline-none transition-colors duration-150 hover:bg-contrast-higher/[0.04] active:bg-contrast-higher/[0.08] focus-visible:shadow-[inset_0_0_0_0.125rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.45)]";

/** The last 30 days, today included, by day: the window every overview trend uses. */
export function useLast30Days(): AnalyticsFilters {
  const today = format(new Date(), "yyyy-MM-dd");
  return useMemo(
    () => ({
      from: format(subDays(new Date(`${today}T00:00:00`), 29), "yyyy-MM-dd"),
      to: today,
      granularity: "day",
    }),
    [today],
  );
}
