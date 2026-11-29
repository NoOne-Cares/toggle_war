// Value detectors. These are a safety net behind the allowlist, not a
// guarantee: free text such as a person's name cannot be recognised.
const DETECTORS: ReadonlyArray<[kind: string, pattern: RegExp]> = [
  ["email", /[^\s@]+@[^\s@]+\.[^\s@]+/],
  // 12 digits, optionally grouped in fours (Aadhaar-like).
  ["national_id", /(?<!\d)\d{4}[ -]?\d{4}[ -]?\d{4}(?!\d)/],
  // 10 or more digits, allowing +, spaces, dots, dashes and brackets.
  ["phone", /(?<!\d)\+?\d(?:[ .()-]{0,2}\d){9,}(?!\d)/],
];

/** The kind of personal data a value looks like, or null. */
export function detectPii(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value);
  for (const [kind, pattern] of DETECTORS) {
    if (pattern.test(text)) return kind;
  }
  return null;
}
