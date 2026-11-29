#!/usr/bin/env node
// Autopilot: watches experiments on self-hosted Flagsmith and rolls back a
// variant that breaches a guardrail.
//
//   node src/cli.ts watch [--config autopilot.yml] [--dry-run]
//   node src/cli.ts once  [--config autopilot.yml] [--dry-run]
//
// Needs FLAGSMITH_API_URL, FLAGSMITH_API_KEY (admin) and FLAGSMITH_DATABASE_URL.
import { parseArgs } from "node:util";
import { checkOnce, type Check, type Dependencies } from "./autopilot.ts";
import { loadConfig } from "./config.ts";
import { adminApi, warehouse } from "./flagsmith.ts";
import { serveReport } from "./report.ts";
import { timeline } from "./timeline.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    config: { type: "string", default: "autopilot.yml" },
    "dry-run": { type: "boolean", default: false },
    timeline: { type: "string", default: "state/timeline.jsonl" },
    "report-port": { type: "string", default: process.env.AUTOPILOT_REPORT_PORT ?? "8789" },
  },
});

const command = positionals[0] ?? "watch";
if (command !== "watch" && command !== "once") {
  console.error("Usage: autopilot watch|once [--config file] [--dry-run]");
  process.exit(2);
}
const need = (name: string) => {
  const value = process.env[name];
  if (!value) {
    console.error(`${name} is not set`);
    process.exit(2);
  }
  return value;
};

const config = loadConfig(values.config!);
const api = adminApi(need("FLAGSMITH_API_URL"), need("FLAGSMITH_API_KEY"));
const db = warehouse(need("FLAGSMITH_DATABASE_URL"));
const log = timeline(values.timeline!);
const settings = { alpha: config.alpha, dryRun: values["dry-run"]! };

const print = (check: Check) => {
  const summary = check.guardrails
    ?.map((g) => `${g.event}[${g.variant}] Δ=${g.delta.toFixed(3)} logΛ=${g.logLambda.toFixed(2)}`)
    .join("  ");
  console.log(
    `${check.at} ${check.experiment}: ${check.kind}${check.reason ? ` (${check.reason})` : ""}${summary ? `  ${summary}` : ""}`,
  );
  if (check.action) console.log(`  → ${check.action.type}${check.action.dryRun ? " (dry run)" : ""}: ${check.action.detail}`);
};

const deps: Dependencies = {
  getExperiment: api.getExperiment,
  loadUnits: db.loadUnits,
  act: api.act,
  record: (check) => {
    log.record(check);
    print(check);
  },
  now: () => new Date(),
};

const runAll = async () => {
  for (const experiment of config.experiments) await checkOnce(experiment, settings, deps);
};

if (command === "once") {
  await runAll();
  await db.close();
} else {
  const port = Number(values["report-port"]);
  serveReport(port, () => log.read());
  console.log(`Autopilot watching ${config.experiments.length} experiment(s) every ${config.intervalSeconds}s${settings.dryRun ? " (dry run)" : ""}`);
  console.log(`Report on http://127.0.0.1:${port}`);
  await runAll();
  setInterval(runAll, config.intervalSeconds * 1000);
}
