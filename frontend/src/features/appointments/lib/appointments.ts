import {
  addDays,
  addMonths,
  addWeeks,
  differenceInMinutes,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import {
  Ban,
  CalendarClock,
  CircleCheck,
  CircleDashed,
  CircleUserRound,
  Stethoscope,
  UserRoundX,
  type LucideIcon,
} from "lucide-react";

import type {
  Appointment,
  AppointmentStatus,
  AppointmentType,
  CalendarRange,
} from "@/features/appointments/api/appointments-api";
import type { Patient } from "@/features/patients/api/patients-api";

export type View = CalendarRange;

/** Weeks start on Monday, in the grid and in the range we ask the API for. */
export const WEEK_STARTS_ON = 1;

/** Height of one minute in the day/week grid: an hour is 4.5rem (72px). */
export const PX_PER_MIN = 1.2;

export const TYPE_LABELS: Record<AppointmentType, string> = {
  consultation: "Consultation",
  cleaning: "Cleaning",
  filling: "Filling",
  root_canal: "Root canal",
  extraction: "Extraction",
  whitening: "Whitening",
  orthodontics: "Orthodontics",
  implant: "Implant",
  surgery: "Surgery",
  follow_up: "Follow-up",
  emergency: "Emergency",
  other: "Other",
};

type BadgeVariant =
  | "default"
  | "secondary"
  | "success"
  | "warning"
  | "destructive";

export const STATUS_META: Record<
  AppointmentStatus,
  { label: string; variant: BadgeVariant; icon: LucideIcon }
> = {
  requested: { label: "Requested", variant: "warning", icon: CircleDashed },
  confirmed: { label: "Confirmed", variant: "default", icon: CircleCheck },
  checked_in: {
    label: "Checked in",
    variant: "success",
    icon: CircleUserRound,
  },
  in_consultation: {
    label: "In consultation",
    variant: "default",
    icon: Stethoscope,
  },
  completed: { label: "Completed", variant: "secondary", icon: CircleCheck },
  cancelled: { label: "Cancelled", variant: "destructive", icon: Ban },
  no_show: { label: "No show", variant: "destructive", icon: UserRoundX },
  rescheduled: {
    label: "Rescheduled",
    variant: "secondary",
    icon: CalendarClock,
  },
};

/** The API rejects any further status change once an appointment reaches one of these. */
export const TERMINAL_STATUSES: ReadonlySet<AppointmentStatus> = new Set([
  "completed",
  "cancelled",
  "no_show",
]);

/** Statuses that end an appointment for good and deserve a confirmation. */
export const CONFIRM_STATUSES: ReadonlySet<AppointmentStatus> = new Set([
  "cancelled",
  "no_show",
]);

/** The next step of the front-desk flow, offered as the one-tap action. */
export const NEXT_STEP: Partial<
  Record<AppointmentStatus, { status: AppointmentStatus; label: string }>
> = {
  requested: { status: "confirmed", label: "Confirm" },
  confirmed: { status: "checked_in", label: "Check in" },
  checked_in: { status: "in_consultation", label: "Start consultation" },
  in_consultation: { status: "completed", label: "Complete" },
  rescheduled: { status: "confirmed", label: "Confirm" },
};

export const FALLBACK_COLOR = "#8E8E93";

/** A dentist's calendar colour, with a neutral grey when none is set. */
export const doctorColorOf = (doctor?: { colorCode?: string | null }) =>
  doctor?.colorCode ?? FALLBACK_COLOR;

export const DURATION_PRESETS = [15, 30, 45, 60, 90] as const;
export const DEFAULT_DURATION = 15;

/** "HH:MM" → minutes from midnight. */
export const clockToMinutes = (value: string) => {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
};

/** Minutes from midnight → "HH:MM". */
export const minutesToClock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export const toDateKey = (d: Date) => format(d, "yyyy-MM-dd");

export function visibleDays(view: View, date: Date): Date[] {
  if (view === "day") return [startOfDay(date)];
  const opts = { weekStartsOn: WEEK_STARTS_ON } as const;
  const start =
    view === "week"
      ? startOfWeek(date, opts)
      : startOfWeek(startOfMonth(date), opts);
  const end =
    view === "week" ? endOfWeek(date, opts) : endOfWeek(endOfMonth(date), opts);
  const days: Date[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) days.push(d);
  return days;
}

export function shiftDate(view: View, date: Date, direction: 1 | -1) {
  if (view === "day") return addDays(date, direction);
  if (view === "week") return addWeeks(date, direction);
  return addMonths(date, direction);
}

export function rangeTitle(view: View, date: Date) {
  if (view === "day") return format(date, "EEEE, d MMMM yyyy");
  if (view === "month") return format(date, "MMMM yyyy");
  const days = visibleDays("week", date);
  const first = days[0];
  const last = days[days.length - 1];
  if (isSameMonth(first, last)) {
    return `${format(first, "d")} – ${format(last, "d MMMM yyyy")}`;
  }
  return first.getFullYear() === last.getFullYear()
    ? `${format(first, "d MMM")} – ${format(last, "d MMM yyyy")}`
    : `${format(first, "d MMM yyyy")} – ${format(last, "d MMM yyyy")}`;
}

export const formatClock = (d: Date) => format(d, "h:mm a");

export function formatDuration(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export const appointmentMinutes = (
  a: Pick<Appointment, "startsAt" | "endsAt">,
) => differenceInMinutes(new Date(a.endsAt), new Date(a.startsAt));

export const patientName = (p?: Pick<Patient, "firstName" | "lastName">) =>
  p ? `${p.firstName} ${p.lastName}`.trim() : "Patient";

export const initials = (name: string) =>
  name
    .replace(/^Dr\.?\s+/i, "")
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

/** An appointment with everything the views need already resolved. */
export type CalendarEvent = Appointment & {
  start: Date;
  end: Date;
  color: string;
  patient: string;
  doctor: string;
};

type Placeable = { startMin: number; endMin: number };

/**
 * Lays overlapping events side by side. Events that touch, directly or through
 * a chain of overlaps, share a cluster and split its width into columns.
 */
export function placeEvents<T extends Placeable>(items: T[]) {
  const sorted = [...items].sort(
    (a, b) => a.startMin - b.startMin || b.endMin - a.endMin,
  );
  const placed: (T & { col: number; cols: number })[] = [];
  let cluster: (T & { col: number; cols: number })[] = [];
  let columnEnds: number[] = [];
  let clusterEnd = -1;

  const flush = () => {
    for (const p of cluster) p.cols = columnEnds.length;
    placed.push(...cluster);
    cluster = [];
    columnEnds = [];
    clusterEnd = -1;
  };

  for (const item of sorted) {
    if (cluster.length && item.startMin >= clusterEnd) flush();
    let col = columnEnds.findIndex((end) => end <= item.startMin);
    if (col === -1) col = columnEnds.length;
    columnEnds[col] = item.endMin;
    cluster.push({ ...item, col, cols: 1 });
    clusterEnd = Math.max(clusterEnd, item.endMin);
  }
  flush();
  return placed;
}
