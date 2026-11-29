// Turns a plan matrix (plans.json) into Flagsmith segments and segment
// overrides, so "which plans get which feature" lives in one file and the flags
// stay editable in the dashboard. Only adds what is missing; it never removes.
//
//   node --env-file=.env --env-file=.env.keys sync-plans.ts local
import { readFileSync } from "node:fs";

const matrix: Record<string, string[]> = JSON.parse(
  readFileSync(new URL("./plans.json", import.meta.url), "utf8"),
);
const model = JSON.parse(readFileSync(new URL("./flagsmith-model.json", import.meta.url), "utf8"));
const environmentName = process.argv[2] ?? "local";
const environment = process.env[`CLIENT_KEY_${environmentName.toUpperCase().replaceAll("-", "_")}`];
const base = (process.env.FLAGSMITH_API_URL ?? "http://localhost:8000").replace(/\/$/, "");
const apiKey = process.env.FLAGSMITH_API_KEY;
if (!environment || !apiKey) {
  console.error("usage: node --env-file=.env --env-file=.env.keys sync-plans.ts <environment>");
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

const project = (await list("projects/")).find((p) => p.name === model.project);
if (!project) throw new Error("Run seed.ts first");
const features = await list(`projects/${project.id}/features/?page_size=100`);
const segments = await list(`projects/${project.id}/segments/?page_size=100`);

async function ensureSegment(plan: string): Promise<number> {
  const name = `plan-${plan}`;
  const found = segments.find((s) => s.name === name);
  if (found) return found.id;
  const created = await api("POST", `projects/${project.id}/segments/`, {
    name,
    project: project.id,
    rules: [
      {
        type: "ALL",
        rules: [{ type: "ANY", conditions: [{ property: "plan", operator: "EQUAL", value: plan }] }],
        conditions: [],
      },
    ],
  });
  segments.push(created);
  return created.id;
}

for (const [featureName, plans] of Object.entries(matrix)) {
  const feature = features.find((f) => f.name === featureName);
  if (!feature) throw new Error(`plans.json names ${featureName}, which is not a flag`);
  const overrides = await list(
    `features/feature-segments/?environment=${(await environmentId())}&feature=${feature.id}`,
  );
  for (const plan of plans) {
    const segment = await ensureSegment(plan);
    if (overrides.some((o) => o.segment === segment)) {
      console.log(`${featureName} for ${plan}: already set`);
      continue;
    }
    await api("POST", `environments/${environment}/features/${feature.id}/create-segment-override/`, {
      feature: feature.id,
      enabled: true,
      feature_state_value: { type: "unicode", string_value: "" },
      feature_segment: { segment },
    });
    console.log(`${featureName} for ${plan}: switched on in ${environmentName}`);
  }
}

async function environmentId(): Promise<number> {
  return (await api("GET", `environments/${environment}/`)).id;
}
