// Creates the project, environments, flags, metrics and experiments described in
// flagsmith-model.json. Safe to run again: existing objects are reused.
//
//   node --env-file=.env seed.ts                          create everything
//   node --env-file=.env seed.ts --start chart@production start one experiment
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

const model = JSON.parse(readFileSync(new URL("./flagsmith-model.json", import.meta.url), "utf8"));
const base = (process.env.FLAGSMITH_API_URL ?? "http://localhost:8000").replace(/\/$/, "");
const apiKey = process.env.FLAGSMITH_API_KEY;
if (!apiKey) {
  console.error("Set FLAGSMITH_API_KEY in setup/.env (Organisation settings > API Keys in the dashboard).");
  process.exit(1);
}

async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${base}/api/v1/${path}`, {
    method,
    headers: { authorization: `Api-Key ${apiKey}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path} -> ${response.status}: ${text.slice(0, 500)}`);
  return (text ? JSON.parse(text) : undefined) as T;
}

const list = async (path: string): Promise<any[]> => {
  const body = await api("GET", path);
  return Array.isArray(body) ? body : body.results;
};

async function ensureProject(): Promise<number> {
  const organisations = await list("organisations/");
  const organisation = organisations[0];
  if (!organisation) throw new Error("The API key can see no organisation");
  const projects = await list(`projects/?organisation=${organisation.id}`);
  const found = projects.find((p) => p.name === model.project);
  if (found) return found.id;
  return (await api("POST", "projects/", { name: model.project, organisation: organisation.id })).id;
}

async function ensureEnvironments(project: number): Promise<Map<string, string>> {
  const existing = await list(`environments/?project=${project}`);
  const keys = new Map<string, string>();
  for (const name of model.environments) {
    const environment =
      existing.find((e) => e.name === name) ?? (await api("POST", "environments/", { name, project }));
    keys.set(name, environment.api_key);
  }
  return keys;
}

async function ensureFeatures(project: number): Promise<Map<string, any>> {
  const byName = new Map<string, any>();
  const existing = await list(`projects/${project}/features/?page_size=100`);
  for (const spec of model.features) {
    let feature = existing.find((f) => f.name === spec.name);
    if (!feature) {
      feature = await api("POST", `projects/${project}/features/`, {
        name: spec.name,
        description: spec.description,
        default_enabled: spec.enabled ?? true,
        ...(spec.variants && {
          type: "MULTIVARIATE",
          initial_value: spec.control,
          multivariate_options: spec.variants.map((v: any) => ({
            type: "unicode",
            string_value: v.value,
            key: v.key,
            default_percentage_allocation: v.weight,
          })),
        }),
      });
      feature = await api("GET", `projects/${project}/features/${feature.id}/`);
    }
    // Variant keys are ignored when a flag is created, so they are set one by
    // one. A variant without a key records no exposures.
    for (const variant of spec.variants ?? []) {
      if (feature.multivariate_options.some((o: any) => o.key === variant.key)) continue;
      const option = feature.multivariate_options.find((o: any) => o.string_value === variant.value);
      if (!option) throw new Error(`${spec.name} has no variant with value ${variant.value}`);
      // The endpoint needs the whole option; a partial update fails with a 500.
      await api("PUT", `projects/${project}/features/${feature.id}/mv-options/${option.id}/`, {
        feature: feature.id,
        type: option.type,
        string_value: option.string_value,
        default_percentage_allocation: option.default_percentage_allocation,
        key: variant.key,
      });
      option.key = variant.key;
    }
    byName.set(spec.name, feature);
  }
  return byName;
}

async function ensureWarehouse(environment: string): Promise<void> {
  const existing = await list(`environments/${environment}/warehouse-connections/`);
  if (existing.length) return;
  await api("POST", `environments/${environment}/warehouse-connections/`, {
    warehouse_type: "postgres",
    config: { source: "flagsmith_database" },
  });
}

async function ensureMetrics(environment: string): Promise<Map<string, number>> {
  const existing = await list(`environments/${environment}/experiment-metrics/?page_size=100`);
  const ids = new Map<string, number>();
  for (const spec of model.metrics) {
    const metric =
      existing.find((m) => m.name === spec.name) ??
      (await api("POST", `environments/${environment}/experiment-metrics/`, {
        name: spec.name,
        aggregation: spec.aggregation,
        direction: spec.direction,
        definition: { version: 1, event: spec.event },
      }));
    ids.set(spec.event, metric.id);
  }
  return ids;
}

async function ensureExperiment(
  environment: string,
  key: string,
  features: Map<string, any>,
  metrics: Map<string, number>,
): Promise<any> {
  const spec = model.experiments[key];
  const existing = await list(`environments/${environment}/experiments/?page_size=100`);
  const found = existing.find((e) => e.name === spec.name);
  if (found) return found;
  const feature = features.get(spec.feature);
  const featureSpec = model.features.find((f: any) => f.name === spec.feature);
  return api("POST", `environments/${environment}/experiments/`, {
    name: spec.name,
    hypothesis: spec.hypothesis,
    feature: feature.id,
    metrics: spec.metrics.map((m: any) => ({ metric: metrics.get(m.event), expected_direction: m.expect })),
    experiment_rollout: {
      enabled: true,
      rollout_percentage: 100,
      feature_state_value: { type: "string", value: featureSpec.control },
      multivariate_feature_state_values: featureSpec.variants.map((v: any) => ({
        multivariate_feature_option: feature.multivariate_options.find((o: any) => o.key === v.key).id,
        percentage_allocation: v.weight,
      })),
    },
  });
}

/** Writes the keys the apps need. The file is gitignored. */
async function writeKeys(environments: Map<string, string>): Promise<void> {
  const lines = ["# Generated by seed.ts. Do not commit."];
  for (const [name, key] of environments) {
    const variable = name.toUpperCase().replaceAll("-", "_");
    const serverKeys = await list(`environments/${key}/api-keys/`);
    const server =
      serverKeys.find((k) => k.name === "hackathon-server") ??
      (await api("POST", `environments/${key}/api-keys/`, { name: "hackathon-server" }));
    lines.push(`CLIENT_KEY_${variable}=${key}`, `SERVER_KEY_${variable}=${server.key}`);
  }
  writeFileSync(new URL("./.env.keys", import.meta.url), lines.join("\n") + "\n");
}

const { values } = parseArgs({ options: { start: { type: "string" } } });

const project = await ensureProject();
const environments = await ensureEnvironments(project);
const features = await ensureFeatures(project);

for (const [name, environment] of environments) {
  await ensureWarehouse(environment);
  const metrics = await ensureMetrics(environment);
  const wanted = Object.keys(model.experiments).filter((key) => model.experiments[key].environments.includes(name));
  for (const key of wanted) {
    const experiment = await ensureExperiment(environment, key, features, metrics);
    if (values.start === `${key}@${name}` && experiment.status === "created") {
      await api("POST", `environments/${environment}/experiments/${experiment.id}/start/`);
      experiment.status = "running";
    }
    console.log(`${name}: "${experiment.name}" is ${experiment.status}`);
  }
}

await writeKeys(environments);
console.log("Keys written to setup/.env.keys");
console.log(`A ChartSafe key if you need one: CHARTSAFE_KEY=${randomBytes(32).toString("hex")}`);
