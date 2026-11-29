// Talks to self-hosted Flagsmith: its admin API to read experiments and act,
// and its own Postgres "Flagsmith database" warehouse to read raw events.
import pg from "pg";
import type { Action, ExperimentConfig, RunningExperiment, Unit } from "./autopilot.ts";
import { CONTROL } from "./autopilot.ts";

const TABLE = "experimentation_sdkexperimentationevent";

export function adminApi(apiUrl: string, apiKey: string, timeoutMs = 10_000) {
  const base = apiUrl.replace(/\/+$/, "") + "/api/v1/";
  async function call(method: string, path: string, body?: unknown): Promise<any> {
    const response = await fetch(base + path, {
      method,
      headers: { Authorization: `Api-Key ${apiKey}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`Flagsmith ${method} ${path}: ${response.status} ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  }
  const items = (page: any): any[] => (Array.isArray(page) ? page : (page?.results ?? []));

  async function getExperiment(config: ExperimentConfig): Promise<RunningExperiment | null> {
    const env = config.environmentKey;
    const listed = items(await call("GET", `environments/${env}/experiments/?page_size=100`)).filter(
      (e) => e.feature?.name === config.feature,
    );
    const chosen = listed.find((e) => e.status === "running") ?? listed[0];
    if (!chosen) return null;
    const detail = await call("GET", `environments/${env}/experiments/${chosen.id}/`);
    // The split the experiment really serves: its rollout, not the environment default.
    const options = new Map<number, string>(detail.feature.multivariate_options.map((o: any) => [o.id, o.key]));
    const split: Record<string, number> = {};
    let allocated = 0;
    for (const value of detail.experiment_rollout?.multivariate_feature_state_values ?? []) {
      const key = options.get(value.multivariate_feature_option);
      if (!key) continue;
      split[key] = value.percentage_allocation / 100;
      allocated += value.percentage_allocation;
    }
    split[CONTROL] = Math.max(0, 100 - allocated) / 100;
    return { id: detail.id, status: detail.status, split };
  }

  async function act(config: ExperimentConfig, experiment: RunningExperiment, action: Action): Promise<string> {
    const env = config.environmentKey;
    if (action === "complete_control") {
      await call("POST", `environments/${env}/experiments/${experiment.id}/complete/`, { rollout_decision: "control" });
      return `experiment ${experiment.id} completed; everyone now gets control`;
    }
    if (action === "pause") {
      await call("POST", `environments/${env}/experiments/${experiment.id}/pause/`);
      return `experiment ${experiment.id} paused`;
    }
    if (!config.killFlag) throw new Error("action kill_flag needs killFlag");
    const environment = await call("GET", `environments/${env}/`);
    const feature = items(
      await call("GET", `projects/${environment.project}/features/?search=${encodeURIComponent(config.killFlag)}`),
    ).find((f) => f.name === config.killFlag);
    if (!feature) throw new Error(`flag ${config.killFlag} not found`);
    const state = items(await call("GET", `environments/${env}/featurestates/?feature=${feature.id}`)).find(
      (s) => !s.feature_segment && !s.identity,
    );
    if (!state) throw new Error(`no environment value for ${config.killFlag}`);
    await call("PATCH", `environments/${env}/featurestates/${state.id}/`, { enabled: true });
    return `kill switch ${config.killFlag} turned on`;
  }

  return { getExperiment, act };
}

/**
 * Units of an experiment straight from the events table: each identity's
 * variant (identities exposed to more than one are left out, as Flagsmith
 * does) and its guardrail events since its first exposure.
 */
export function warehouse(databaseUrl: string) {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 2 });
  async function loadUnits(config: ExperimentConfig, experimentId: number): Promise<Unit[]> {
    const events = config.guardrails.map((g) => g.event);
    const { rows } = await pool.query(
      `WITH exposures AS (
         SELECT identifier, min(value) AS variant, count(DISTINCT value) AS variants, min(timestamp) AS first_exposure
         FROM ${TABLE}
         WHERE environment_key = $1 AND event = '$flag_exposure' AND feature_name = $2
           AND metadata IS NOT NULL AND metadata::jsonb ->> 'experiment_id' = $3
         GROUP BY identifier
       )
       SELECT e.identifier, e.variant, m.event, count(m.id)::int AS n
       FROM exposures e
       LEFT JOIN ${TABLE} m
         ON m.environment_key = $1 AND m.identifier = e.identifier
        AND m.event = ANY($4) AND m.timestamp >= e.first_exposure
       WHERE e.variants = 1
       GROUP BY 1, 2, 3`,
      [config.environmentKey, config.feature, String(experimentId), events],
    );
    const units = new Map<string, Unit>();
    for (const row of rows) {
      const unit: Unit = units.get(row.identifier) ?? { variant: row.variant, counts: {} };
      if (row.event) unit.counts[row.event] = row.n;
      units.set(row.identifier, unit);
    }
    return [...units.values()];
  }
  return { loadUnits, close: () => pool.end() };
}
