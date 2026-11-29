// "Acme Clinic": a tiny multi-tenant app using @predent-flagsmith/express.
// On its first start it sets up the fresh Flagsmith next to it, so the whole
// starter comes up with one command.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import express from "express";
import { createTenantFlags } from "../../tenant-kit/express/src/index.ts";

const admin = process.env.FLAGSMITH_ADMIN_URL ?? "http://flagsmith:8000";
const gateway = process.env.GATEWAY_URL ?? "http://chartsafe:8787";
const dashboard = process.env.DASHBOARD_URL ?? "http://localhost:8000";
const stateFile = process.env.STATE_FILE ?? "/data/state.json";
const port = Number(process.env.PORT ?? 3000);

const CLINICS = [
  { id: "smile-free", name: "Smile Studio", plan: "free" },
  { id: "bright-pro", name: "Bright Dental", plan: "pro" },
];

interface State {
  email: string;
  password: string;
  serverKey: string;
}

async function api(path: string, body?: unknown, token?: string): Promise<any> {
  const response = await fetch(`${admin}/api/v1/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(token && { authorization: `Token ${token}` }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${path} -> ${response.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : undefined;
}

async function waitFor(url: string) {
  for (let attempt = 0; attempt < 90; attempt++) {
    if (await fetch(url).then((r) => r.ok, () => false)) return;
    await sleep(2000);
  }
  throw new Error(`${url} did not become ready`);
}

/** Creates the admin, project, flags and plan segment on a brand-new Flagsmith. */
async function bootstrap(): Promise<State> {
  const email = "admin@acme.example";
  const password = randomBytes(18).toString("base64url");
  // Accepted only while Flagsmith has no users.
  const { key: token } = await api("auth/users/", {
    email,
    password,
    re_password: password,
    first_name: "Acme",
    last_name: "Admin",
    superuser: true,
  });
  const organisation = await api("organisations/", { name: "Acme Clinics" }, token);
  const project = await api("projects/", { name: "acme", organisation: organisation.id }, token);
  const environment = await api("environments/", { name: "development", project: project.id }, token);
  const feature = (name: string, description: string) =>
    api(`projects/${project.id}/features/`, { name, description, default_enabled: false }, token);
  const reports = await feature("advanced_reports", "Reports for paying clinics");
  await feature("kill_reports", "Turn ON to switch reports off");

  const segment = await api(
    `projects/${project.id}/segments/`,
    {
      name: "plan-pro",
      project: project.id,
      rules: [
        {
          type: "ALL",
          rules: [{ type: "ANY", conditions: [{ property: "plan", operator: "EQUAL", value: "pro" }] }],
          conditions: [],
        },
      ],
    },
    token,
  );
  await api(
    `environments/${environment.api_key}/features/${reports.id}/create-segment-override/`,
    {
      feature: reports.id,
      enabled: true,
      feature_state_value: { type: "unicode", string_value: "" },
      feature_segment: { segment: segment.id },
    },
    token,
  );
  const server = await api(`environments/${environment.api_key}/api-keys/`, { name: "acme-app" }, token);
  return { email, password, serverKey: server.key };
}

async function loadState(): Promise<State> {
  if (existsSync(stateFile)) return JSON.parse(readFileSync(stateFile, "utf8")) as State;
  const state = await bootstrap();
  mkdirSync(dirname(stateFile), { recursive: true });
  writeFileSync(stateFile, JSON.stringify(state), { mode: 0o600 });
  return state;
}

await waitFor(`${admin}/health/liveness/`);
await waitFor(`${gateway}/health`);
const state = await loadState();

const flags = createTenantFlags({
  environmentKey: state.serverKey,
  apiUrl: `${gateway}/api/v1/`,
  // Short, so a change in the dashboard shows up quickly in the demo.
  cacheSeconds: 2,
  resolveTenant: (req) => {
    const clinic = CLINICS.find((c) => c.id === req.params.clinicId);
    return clinic ? { id: clinic.id, traits: { plan: clinic.plan } } : null;
  },
  onError: (error) => console.warn("Flagsmith:", error instanceof Error ? error.message : error),
});

const app = express();

app.get(
  "/clinics/:clinicId/reports",
  flags.killSwitch("kill_reports"),
  flags.requireFlag("advanced_reports"),
  (req, res) => void res.json({ clinic: req.params.clinicId, report: "42 visits this week" }),
);

app.get("/", async (_req, res) => {
  const rows = await Promise.all(
    CLINICS.map(async (clinic) => {
      const set = await flags.forTenant({ id: clinic.id, traits: { plan: clinic.plan } });
      const open = set.enabled("advanced_reports") && !set.enabled("kill_reports");
      return `<tr><td>${clinic.name}</td><td>${clinic.plan}</td><td>${open ? "✅ on" : "⛔ off"}</td>
<td><a href="/clinics/${clinic.id}/reports">open reports</a></td></tr>`;
    }),
  );
  res.type("html").send(`<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="3">
<title>Acme Clinic</title><style>body{font:16px system-ui;max-width:40rem;margin:3rem auto;padding:0 1rem}
td,th{padding:.5rem 1rem;border-bottom:1px solid #ccc;text-align:left}</style>
<h1>Acme Clinic</h1><p>Flags are evaluated per clinic. Change them in
<a href="${dashboard}">Flagsmith</a> and watch this page.</p>
<table><tr><th>Clinic</th><th>Plan</th><th>Reports</th><th></th></tr>${rows.join("")}</table>`);
});

app.listen(port, () => {
  console.log(`\nAcme Clinic is ready.\n  Flagsmith dashboard: ${dashboard}`);
  console.log(`  Sign in with ${state.email} / ${state.password}  (local demo account)\n`);
});
