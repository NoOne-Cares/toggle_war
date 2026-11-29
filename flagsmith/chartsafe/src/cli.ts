#!/usr/bin/env node
import { parseArgs } from "node:util";
import { auditDatabase, purgeEvents } from "./audit.ts";
import { loadPolicy } from "./policy.ts";
import { createPseudonymiser } from "./pseudonym.ts";
import { createReportServer } from "./report.ts";
import { createGateway } from "./server.ts";
import { Stats } from "./stats.ts";

const USAGE = `chartsafe <command>

  serve                         run the gateway and the local report page
  hash <identifier>             pseudonym to search for in the Flagsmith dashboard
  audit [--db <url>]            look for personal data in stored experiment events
  purge --older-than <days>     count old events; add --apply to delete them

Environment: CHARTSAFE_KEY (required for serve and hash, 32+ characters),
FLAGSMITH_URL, CHARTSAFE_POLICY, CHARTSAFE_PORT, CHARTSAFE_REPORT_HOST,
CHARTSAFE_REPORT_PORT, CHARTSAFE_ALLOWED_ORIGINS, CHARTSAFE_ENVIRONMENT_DOCUMENT,
CHARTSAFE_DATABASE_URL`;

const env = process.env;
const policyPath = env.CHARTSAFE_POLICY ?? "chartsafe.yml";

function requireKey(): string {
  if (!env.CHARTSAFE_KEY) throw new Error("Set CHARTSAFE_KEY (32+ random characters)");
  return env.CHARTSAFE_KEY;
}

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { db: { type: "string" }, "older-than": { type: "string" }, apply: { type: "boolean" } },
  });
  const [command, argument] = positionals;
  const database = () => {
    const url = values.db ?? env.CHARTSAFE_DATABASE_URL;
    if (!url) throw new Error("Pass --db or set CHARTSAFE_DATABASE_URL");
    return url;
  };

  if (command === "serve") {
    const stats = new Stats();
    const gateway = createGateway({
      upstream: env.FLAGSMITH_URL ?? "http://localhost:8000",
      policy: loadPolicy(policyPath),
      pseudonymise: createPseudonymiser(requireKey()),
      stats,
      allowEnvironmentDocument: env.CHARTSAFE_ENVIRONMENT_DOCUMENT === "true",
      allowedOrigins: env.CHARTSAFE_ALLOWED_ORIGINS?.split(",").map((o) => o.trim()) ?? "*",
    });
    const port = Number(env.CHARTSAFE_PORT ?? 8787);
    const reportPort = Number(env.CHARTSAFE_REPORT_PORT ?? 8788);
    const reportHost = env.CHARTSAFE_REPORT_HOST ?? "127.0.0.1";
    gateway.listen(port, () => console.log(`ChartSafe gateway on :${port}`));
    createReportServer(stats).listen(reportPort, reportHost, () =>
      console.log(`Report (keep private) on http://${reportHost}:${reportPort}`),
    );
    for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => process.exit(0));
  } else if (command === "hash" && argument) {
    console.log(createPseudonymiser(requireKey())(argument));
  } else if (command === "audit") {
    const summary = await auditDatabase(database(), loadPolicy(policyPath));
    console.log(`Events scanned:             ${summary.events}`);
    console.log(`Events with raw identifier: ${summary.rawIdentifiers}`);
    console.log(`Events with personal data:  ${summary.eventsWithPii}`);
    for (const [where, count] of summary.findings) console.log(`  ${where}: ${count}`);
    for (const [key, count] of summary.unlistedTraits) {
      console.log(`  trait ${key} is not in the policy: ${count}`);
    }
    if (summary.eventsWithPii > 0) process.exitCode = 1;
  } else if (command === "purge") {
    const days = Number(values["older-than"]?.replace(/d$/, ""));
    if (!Number.isInteger(days) || days < 1) throw new Error("--older-than needs a whole number of days");
    const count = await purgeEvents(database(), days, values.apply ?? false);
    console.log(values.apply ? `Deleted ${count} events` : `${count} events would be deleted (add --apply)`);
  } else {
    console.log(USAGE);
    process.exitCode = command ? 1 : 0;
  }
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
