import { isValid, parse } from "date-fns";

export type Period = "AM" | "PM";

export const pad = (n: number) => String(n).padStart(2, "0");

/** "HH:MM" (24h) → 12h parts, or null when empty/invalid. */
export function parseTime(value?: string) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value ?? "");
  if (!match) return null;
  const h24 = Number(match[1]);
  return {
    hour: h24 % 12 || 12,
    minute: Number(match[2]),
    period: (h24 >= 12 ? "PM" : "AM") as Period,
  };
}

/** 12h parts → 24h "HH:MM", the format the API stores. */
export const toTime24 = (hour: number, minute: number, period: Period) =>
  `${pad((hour % 12) + (period === "PM" ? 12 : 0))}:${pad(minute)}`;

/** "8:00 AM" for display. */
export function formatTime(value?: string) {
  const t = parseTime(value);
  return t ? `${t.hour}:${pad(t.minute)} ${t.period}` : null;
}

/** API "yyyy-MM-dd" → a local Date, or undefined when empty/invalid. */
export function parseDate(value?: string) {
  if (!value) return undefined;
  const date = parse(value, "yyyy-MM-dd", new Date());
  return isValid(date) ? date : undefined;
}
