import { format } from "date-fns";

import type { Granularity, PatientRef, PaymentMethod } from "@/features/analytics/api/analytics-api";
import { parseDate } from "@/lib/time";

const money = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});
const compactMoney = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  notation: "compact",
  maximumFractionDigits: 1,
});
const count = new Intl.NumberFormat("en-IN");
const compactCount = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 });

/** Whole rupees: headline figures don't need paise. */
export const rupees = (value: number | null | undefined) =>
  value == null ? "—" : money.format(Number(value));

/** "₹1.2L" for axes and tight spaces. */
export const rupeesShort = (value: number) => compactMoney.format(Number(value));

export const num = (value: number | null | undefined) =>
  value == null ? "—" : count.format(Number(value));

export const numShort = (value: number) => compactCount.format(Number(value));

/** Rates arrive as 0–100. */
export const pct = (value: number | null | undefined, digits = 0) =>
  value == null ? "—" : `${Number(value).toFixed(digits)}%`;

export const days = (value: number | null | undefined) =>
  value == null ? "—" : `${Number(value).toFixed(1)} d`;

export const fullName = (p?: { firstName?: string; lastName?: string } | null) =>
  p ? `${p.firstName ?? ""} ${p.lastName ?? ""}`.trim() || "—" : "—";

export const patientName = (p?: PatientRef | null) => fullName(p);

export const doctorName = (name: string | null | undefined) => name ?? "Former doctor";

/** "Dr. Priya Sharma" → "PS". */
export const initials = (name: string) =>
  name
    .replace(/^dr\.?\s+/i, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

/** A series bucket ("2026-10-01") labelled for its size: a day, a week's Monday, or a month. */
export function bucketLabel(bucket: string, granularity: Granularity) {
  const date = parseDate(bucket.slice(0, 10));
  if (!date) return bucket;
  return format(date, granularity === "month" ? "MMM yy" : "d MMM");
}

export function bucketTitle(bucket: string, granularity: Granularity) {
  const date = parseDate(bucket.slice(0, 10));
  if (!date) return bucket;
  if (granularity === "month") return format(date, "MMMM yyyy");
  if (granularity === "week") return `Week of ${format(date, "d MMM yyyy")}`;
  return format(date, "EEE, d MMM yyyy");
}

export const rangeLabel = (from: string, to: string) => {
  const a = parseDate(from);
  const b = parseDate(to);
  if (!a || !b) return `${from} – ${to}`;
  const sameYear = a.getFullYear() === b.getFullYear();
  return `${format(a, sameYear ? "d MMM" : "d MMM yyyy")} – ${format(b, "d MMM yyyy")}`;
};

export const METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: "Cash",
  card: "Card",
  upi: "UPI",
  bank_transfer: "Bank transfer",
  insurance: "Insurance",
  other: "Other",
};

/** Snake-case API words as a person writes them. */
export const words = (value: string) =>
  value ? value.charAt(0).toUpperCase() + value.slice(1).replace(/_/g, " ") : "—";

/** Object counts from the API as rows, largest first. */
export const entries = (record: Record<string, number> | undefined) =>
  Object.entries(record ?? {})
    .map(([key, value]) => ({ key, value: Number(value) }))
    .sort((a, b) => b.value - a.value);

/** "1 day", "3 days". */
export const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
