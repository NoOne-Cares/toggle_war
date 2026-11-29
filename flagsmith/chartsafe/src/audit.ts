import pg from "pg";
import { detectPii } from "./pii.ts";
import type { Policy } from "./policy.ts";
import { PSEUDONYM_PREFIX } from "./pseudonym.ts";

// The "Flagsmith database" warehouse's event table.
const TABLE = "experimentation_sdkexperimentationevent";
const PAGE = 5000;

export interface AuditRow {
  identifier: string | null;
  value: string | null;
  traits: string | null;
  metadata: string | null;
}

export interface AuditSummary {
  events: number;
  rawIdentifiers: number;
  eventsWithPii: number;
  /** "where (kind)" to number of events. Never contains the values. */
  findings: Map<string, number>;
  unlistedTraits: Map<string, number>;
}

export const emptySummary = (): AuditSummary => ({
  events: 0,
  rawIdentifiers: 0,
  eventsWithPii: 0,
  findings: new Map(),
  unlistedTraits: new Map(),
});

const bump = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);

function parseObject(text: string | null): Record<string, unknown> {
  if (!text) return {};
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function auditRow(summary: AuditSummary, row: AuditRow, policy?: Policy): void {
  summary.events += 1;
  let found = false;
  const check = (where: string, value: unknown) => {
    const kind = detectPii(value);
    if (!kind) return;
    found = true;
    bump(summary.findings, `${where} (${kind})`);
  };
  // A pseudonym is hex and could contain long digit runs, so it is not scanned.
  if (row.identifier && !row.identifier.startsWith(PSEUDONYM_PREFIX)) {
    summary.rawIdentifiers += 1;
    check("identifier", row.identifier);
  }
  check("value", row.value);
  for (const [key, value] of Object.entries(parseObject(row.traits))) {
    check(`trait ${key}`, value);
    if (policy && !policy.traits.has(key)) bump(summary.unlistedTraits, key);
  }
  for (const [key, value] of Object.entries(parseObject(row.metadata))) {
    if (key !== "sdk_version" && key !== "experiment_id") check(`metadata ${key}`, value);
  }
  if (found) summary.eventsWithPii += 1;
}

async function withClient<T>(
  connectionString: string,
  work: (client: pg.Client) => Promise<T>,
): Promise<T> {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

export function auditDatabase(connectionString: string, policy?: Policy): Promise<AuditSummary> {
  return withClient(connectionString, async (client) => {
    await client.query("BEGIN READ ONLY");
    const summary = emptySummary();
    let lastId = "0";
    for (;;) {
      const { rows } = await client.query<AuditRow & { id: string }>(
        `SELECT id, identifier, value, traits, metadata FROM ${TABLE} WHERE id > $1 ORDER BY id LIMIT ${PAGE}`,
        [lastId],
      );
      for (const row of rows) auditRow(summary, row, policy);
      if (rows.length < PAGE) break;
      lastId = rows[rows.length - 1]!.id;
    }
    await client.query("COMMIT");
    return summary;
  });
}

/** Deletes old events. A dry run unless `apply` is set. */
export function purgeEvents(connectionString: string, days: number, apply: boolean): Promise<number> {
  return withClient(connectionString, async (client) => {
    const where = `FROM ${TABLE} WHERE timestamp < now() - make_interval(days => $1)`;
    if (apply) return (await client.query(`DELETE ${where}`, [days])).rowCount ?? 0;
    const { rows } = await client.query<{ count: string }>(`SELECT count(*) AS count ${where}`, [days]);
    return Number(rows[0]!.count);
  });
}
