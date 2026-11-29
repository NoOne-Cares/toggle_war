// Timezone-aware date/time handling for bookings and the receptionist's
// day/week/month schedule bounds. Everything here converts a LOCAL
// wall-clock date+time in the organization's IANA timezone into the true
// UTC instant it represents — using Organization.timezone (see
// prisma/control/schema.prisma). This replaced an earlier version that
// treated local numbers as literal UTC (e.g. "14:30" stored as 14:30:00Z
// regardless of timezone): that was internally self-consistent for calendar-
// day BUCKETING, but wrong for anything comparing a stored time against the
// real current instant — e.g. completing an appointment "on time" in a
// timezone ahead of UTC could store startsAt several hours later than
// intended, making `now` appear to be BEFORE it and crashing the DB's
// time_range check when endsAt was set to the (earlier) real "now".
//
// A "calendar date" throughout this file is a plain Y-M-D with no attached
// instant, encoded (by convention, matching how `z.coerce.date()` parses a
// date-only string) as a Date whose OWN UTC getters recover that Y-M-D —
// e.g. new Date("2026-09-21") -> getUTCFullYear()=2026, getUTCMonth()=8,
// getUTCDate()=21. Never read a calendar date's timezone-local Y-M-D; it
// isn't one until resolveTodayInTimezone() below builds it from a real
// instant.

export type ScheduleRange = "day" | "week" | "month";

const HH_MM = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidHhMm(value: string): boolean {
  return HH_MM.test(value);
}

// (wall-clock numbers for `timezone` at `instant`, read as if they were UTC)
// minus (the true instant) — positive for zones ahead of UTC (e.g. IST is
// +19,800,000ms). A single reading is exact for any timezone with no DST
// transition in play (true for every timezone this product currently
// targets, e.g. Asia/Kolkata never observes DST).
function tzOffsetMs(timezone: string, instant: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const hour = get("hour") % 24; // some locales render local midnight as "24"
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), hour, get("minute"), get("second"));
  return asUtc - instant.getTime();
}

// Converts a LOCAL wall-clock date+time (a calendar date's Y-M-D plus an
// hour/minute) in `timezone` into the true UTC instant it represents. Falls
// back to treating the numbers as literal UTC if `timezone` is invalid,
// rather than throwing.
function zonedTimeToUtc(timezone: string, year: number, month: number, day: number, hour: number, minute: number): Date {
  const guess = new Date(Date.UTC(year, month - 1, day, hour, minute));
  try {
    const offset = tzOffsetMs(timezone, guess);
    return new Date(guess.getTime() - offset);
  } catch {
    return guess;
  }
}

// Returns the calendar date `instant` falls on IN `timezone`, encoded the
// standard way (see file header) so it can be passed anywhere a calendar
// date is expected — combineDateAndTimeInTimezone's `date`,
// resolveRangeBounds's `anchor`, etc. This is the ONLY place a real instant
// gets converted into a calendar date; every other function in this file
// takes a calendar date already in that form (e.g. straight from
// `z.coerce.date()` on a date-only string) and never needs to re-derive it.
// Used both for "today" (instant = now, e.g. for GET /appointments/today)
// and for recovering an existing appointment's local calendar date when
// only its time is being changed on reschedule.
export function localCalendarDateOf(instant: Date, timezone: string): Date {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(instant);
    const year = Number(parts.find((p) => p.type === "year")?.value);
    const month = Number(parts.find((p) => p.type === "month")?.value);
    const day = Number(parts.find((p) => p.type === "day")?.value);
    return new Date(Date.UTC(year, month - 1, day));
  } catch {
    return new Date(Date.UTC(instant.getUTCFullYear(), instant.getUTCMonth(), instant.getUTCDate()));
  }
}

// Combines a calendar `date` with a "HH:MM" (24h) LOCAL time-of-day in
// `timezone` into the true UTC instant — used for a booking's `startTime`
// and for resolving the clinic's opening/closing time against a date.
export function combineDateAndTimeInTimezone(date: Date, hhmm: string, timezone: string): Date {
  const match = HH_MM.exec(hhmm);
  if (!match) {
    throw new RangeError(`Invalid HH:MM time: ${hhmm}`);
  }
  const [, hours, minutes] = match;
  return zonedTimeToUtc(timezone, date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), Number(hours), Number(minutes));
}

// Given a UTC instant, returns the "HH:MM" local wall-clock time it
// represents in `timezone` — the inverse of combineDateAndTimeInTimezone's
// time component. Used when rescheduling only the date (or only the doctor)
// and the current time-of-day needs to be carried over.
export function localHhMm(instant: Date, timezone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
    }).formatToParts(instant);
    const hour = String(Number(parts.find((p) => p.type === "hour")?.value) % 24).padStart(2, "0");
    const minute = parts.find((p) => p.type === "minute")?.value ?? "00";
    return `${hour}:${minute}`;
  } catch {
    return `${String(instant.getUTCHours()).padStart(2, "0")}:${String(instant.getUTCMinutes()).padStart(2, "0")}`;
  }
}

// Pure calendar-date arithmetic (adding days, day-of-week) — operates on
// Y-M-D triples only, never on instants, leaning on Date.UTC's automatic
// overflow handling (e.g. day 32 rolls into next month).
function addCalendarDays(cal: { year: number; month: number; day: number }, days: number): { year: number; month: number; day: number } {
  const d = new Date(Date.UTC(cal.year, cal.month - 1, cal.day + days));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

function weekdayOf(cal: { year: number; month: number; day: number }): number {
  return new Date(Date.UTC(cal.year, cal.month - 1, cal.day)).getUTCDay(); // 0 = Sunday .. 6 = Saturday
}

function calendarOf(date: Date): { year: number; month: number; day: number } {
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

// Day/week/month bounds for the receptionist's daily queue and the
// doctor-schedule filters, as true UTC instants — e.g. "day" is local
// midnight to local-midnight-next-day IN `timezone`, not a UTC calendar day.
// `anchor` is a calendar date (see file header); when it defaults to
// `new Date()` here, that instant's OWN UTC-Y-M-D is used as the calendar
// date — callers wanting "today in the org's timezone" must pass
// localCalendarDateOf(new Date(), timezone) explicitly instead of relying on
// this default, which is why AppointmentService always does so.
export function resolveRangeBounds(timezone: string, range: ScheduleRange, anchor: Date = new Date()): { from: Date; to: Date } {
  const today = calendarOf(anchor);

  switch (range) {
    case "day": {
      const from = zonedTimeToUtc(timezone, today.year, today.month, today.day, 0, 0);
      const nextDay = addCalendarDays(today, 1);
      const to = zonedTimeToUtc(timezone, nextDay.year, nextDay.month, nextDay.day, 0, 0);
      return { from, to };
    }
    case "week": {
      // Monday-start calendar week, matching typical clinic scheduling conventions.
      const weekday = weekdayOf(today);
      const diffToMonday = weekday === 0 ? -6 : 1 - weekday;
      const monday = addCalendarDays(today, diffToMonday);
      const nextMonday = addCalendarDays(monday, 7);
      const from = zonedTimeToUtc(timezone, monday.year, monday.month, monday.day, 0, 0);
      const to = zonedTimeToUtc(timezone, nextMonday.year, nextMonday.month, nextMonday.day, 0, 0);
      return { from, to };
    }
    case "month": {
      const from = zonedTimeToUtc(timezone, today.year, today.month, 1, 0, 0);
      const nextMonth = today.month === 12 ? { year: today.year + 1, month: 1 } : { year: today.year, month: today.month + 1 };
      const to = zonedTimeToUtc(timezone, nextMonth.year, nextMonth.month, 1, 0, 0);
      return { from, to };
    }
  }
}

// Inclusive local calendar dates [fromDate, toDate] -> half-open UTC
// instants [local midnight of fromDate, local midnight after toDate).
export function localDateRangeToUtc(timezone: string, fromDate: Date, toDate: Date): { from: Date; to: Date } {
  const start = calendarOf(fromDate);
  const end = addCalendarDays(calendarOf(toDate), 1);
  return {
    from: zonedTimeToUtc(timezone, start.year, start.month, start.day, 0, 0),
    to: zonedTimeToUtc(timezone, end.year, end.month, end.day, 0, 0),
  };
}
