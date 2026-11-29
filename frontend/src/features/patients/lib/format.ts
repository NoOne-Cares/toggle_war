const money = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 2,
});

/** Formats a number or a decimal string such as "1500.00". */
export const formatMoney = (value: number | string) =>
  money.format(Number(value));

const date = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

export const formatDate = (iso?: string | null) =>
  iso ? date.format(new Date(iso)) : "—";

/** A short, readable reference for a UUID. */
export const shortId = (id: string) => id.slice(0, 8).toUpperCase();

/** "snake_case" or "camelCase" to "Sentence case". */
export const humanize = (key: string) =>
  key
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/^./, (c) => c.toUpperCase());

/** Flattens a free-form object from the API (address, insurance…) into label/value pairs. */
export function objectEntries(
  value: Record<string, unknown> | null | undefined,
): { label: string; value: string }[] {
  if (!value) return [];
  return Object.entries(value)
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([k, v]) => ({
      label: humanize(k),
      value: Array.isArray(v)
        ? v.join(", ")
        : typeof v === "object"
          ? Object.values(v as object).join(", ")
          : String(v),
    }));
}

/** "a, b ,c" to ["a", "b", "c"]. */
export const splitList = (value: string) =>
  value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
