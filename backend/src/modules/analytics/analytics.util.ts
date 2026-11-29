export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

// Percentage (0-100, one decimal) or null when the denominator is zero.
export function pct(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;
}

export function metric(value: number | null, previous: number | null) {
  const comparable = value !== null && previous !== null;
  return {
    value,
    previous,
    delta: comparable ? round2(value - previous) : null,
    changePct: comparable && previous !== 0 ? Math.round(((value - previous) / Math.abs(previous)) * 1000) / 10 : null,
  };
}

// Continuous series over every bucket key, with `empty()` for buckets that had no rows.
export function fillSeries<T extends object>(keys: string[], rows: Map<string, T>, empty: () => T): ({ bucket: string } & T)[] {
  return keys.map((bucket) => ({ bucket, ...(rows.get(bucket) ?? empty()) }));
}

export function minutesOfDay(hhmm: string): number {
  const [hours, minutes] = hhmm.split(":").map(Number);
  return hours * 60 + minutes;
}
