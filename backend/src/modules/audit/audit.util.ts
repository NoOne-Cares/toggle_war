export type AuditChanges = Record<string, { from: unknown; to: unknown }>;

// Decimal/Date serialise via toJSON; BigInt has none, so stringify it.
export function toJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (_key, v) => (typeof v === "bigint" ? v.toString() : v)));
}

function normalise(value: unknown): unknown {
  return value === undefined ? null : toJson(value);
}

// Only the listed fields, only if they changed. Fields in `redact` record that
// they changed but never their content (e.g. free-text clinical notes).
export function diff<T extends Record<string, unknown>>(
  before: T,
  after: Partial<T>,
  fields: readonly (keyof T & string)[],
  redact: readonly (keyof T & string)[] = [],
): AuditChanges | null {
  const changes: AuditChanges = {};
  for (const field of fields) {
    if (!(field in after)) continue;
    const from = normalise(before[field]);
    const to = normalise(after[field]);
    if (JSON.stringify(from) === JSON.stringify(to)) continue;
    changes[field] = redact.includes(field) ? { from: "[redacted]", to: "[changed]" } : { from, to };
  }
  return Object.keys(changes).length > 0 ? changes : null;
}
