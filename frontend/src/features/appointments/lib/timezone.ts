import { useEffect, useState } from "react";

// The API speaks real instants (ISO with Z); the clinic thinks in its own
// timezone (GET /organization → timezone). The calendar works with "floating"
// Dates: a Date whose local fields already hold the clinic's wall-clock time,
// so date-fns formatting and day maths need no timezone awareness of their own.

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string) {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    });
    formatters.set(timeZone, f);
  }
  return f;
}

function zonedParts(instant: number, timeZone: string) {
  const parts: Record<string, number> = {};
  for (const p of formatterFor(timeZone).formatToParts(new Date(instant))) {
    if (p.type !== "literal") parts[p.type] = Number(p.value);
  }
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: parts.hour % 24,
    minute: parts.minute,
  };
}

/** The browser's own zone, used only when the clinic's can't be loaded. */
export const browserTimeZone = () =>
  Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/** Every IANA zone the browser knows, with the clinic's own included even if it isn't listed. */
export function allTimeZones(current?: string) {
  const zones: string[] =
    typeof Intl.supportedValuesOf === "function"
      ? Intl.supportedValuesOf("timeZone")
      : ["UTC", "Asia/Kolkata", "Europe/London", "America/New_York"];
  return current && !zones.includes(current) ? [current, ...zones] : zones;
}

/** "Asia/Kolkata (GMT+5:30)" */
export function timeZoneLabel(timeZone: string) {
  try {
    const offset = new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "shortOffset",
    })
      .formatToParts(new Date())
      .find((p) => p.type === "timeZoneName")?.value;
    return offset ? `${timeZone} (${offset})` : timeZone;
  } catch {
    return timeZone;
  }
}

/** An API instant → the clinic's wall-clock time, as a floating local Date. */
export function fromApi(iso: string, timeZone: string) {
  const p = zonedParts(new Date(iso).getTime(), timeZone);
  return new Date(p.year, p.month - 1, p.day, p.hour, p.minute);
}

/** A clinic wall-clock time (floating Date) → the real instant, as an ISO string. */
export function toApi(wall: Date, timeZone: string) {
  const asUtc = Date.UTC(
    wall.getFullYear(),
    wall.getMonth(),
    wall.getDate(),
    wall.getHours(),
    wall.getMinutes(),
  );
  // Correct by the zone's offset at the guess, then once more in case that crossed a DST change.
  let instant = asUtc;
  for (let i = 0; i < 2; i++) {
    const p = zonedParts(instant, timeZone);
    const shown = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    instant = asUtc - (shown - instant);
  }
  return new Date(instant).toISOString();
}

/** The current clinic wall-clock time, ticking often enough to move the "now" line smoothly. */
export function useNow(timeZone: string, intervalMs = 30_000) {
  // The instant is the state; the wall-clock reading is derived, so a zone change applies at once.
  const [instant, setInstant] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setInstant(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return fromApi(new Date(instant).toISOString(), timeZone);
}
