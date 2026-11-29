// Eight appointment statuses are too many colours for one chart, so they fold into
// five groups that answer "how did the day go". The colour order was validated as a
// stack (adjacent pairs, light and dark): don't reorder it without re-running the check.
export const APPOINTMENT_GROUPS = [
  { key: "completed", label: "Completed", color: "var(--viz-1)", statuses: ["completed"] },
  { key: "inClinic", label: "In clinic", color: "var(--viz-3)", statuses: ["checked_in", "in_consultation"] },
  { key: "upcoming", label: "Upcoming", color: "var(--viz-4)", statuses: ["requested", "confirmed", "rescheduled"] },
  { key: "cancelled", label: "Cancelled", color: "var(--viz-7)", statuses: ["cancelled"] },
  { key: "noShow", label: "No-show", color: "var(--viz-8)", statuses: ["no_show"] },
] as const;

export type AppointmentGroupKey = (typeof APPOINTMENT_GROUPS)[number]["key"];

/** Sums a status → count record into the five groups. */
export function groupStatuses(byStatus: Record<string, number | string | undefined>) {
  return Object.fromEntries(
    APPOINTMENT_GROUPS.map((g) => [
      g.key,
      g.statuses.reduce((sum, s) => sum + (Number(byStatus[s]) || 0), 0),
    ]),
  ) as Record<AppointmentGroupKey, number>;
}
