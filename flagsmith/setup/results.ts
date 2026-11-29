// Asks Flagsmith to recompute an environment's experiment results and prints
// them. Flagsmith allows one refresh per experiment every 5 minutes.
//
//   node --env-file=.env --env-file=.env.keys results.ts simulation-aa
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const environment = process.argv[2] ?? "production";
const base = (process.env.FLAGSMITH_API_URL ?? "http://localhost:8000").replace(/\/$/, "");
const key = process.env[`CLIENT_KEY_${environment.toUpperCase().replaceAll("-", "_")}`];
const apiKey = process.env.FLAGSMITH_API_KEY;
if (!key || !apiKey) {
  console.error("usage: node --env-file=.env --env-file=.env.keys results.ts <environment>");
  process.exit(1);
}

async function api(method: string, path: string) {
  const response = await fetch(`${base}/api/v1/environments/${key}/${path}`, {
    method,
    headers: { authorization: `Api-Key ${apiKey}` },
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : undefined };
}

const listed = (await api("GET", "experiments/")).body;
const experiments: any[] = Array.isArray(listed) ? listed : listed.results;
const metricList = (await api("GET", "experiment-metrics/?page_size=100")).body;
const metricNames = new Map<number, string>(
  (Array.isArray(metricList) ? metricList : metricList.results).map((m: any) => [m.id, m.name]),
);
const percent = (n: number) => `${(n * 100).toFixed(1)}%`;
const model = JSON.parse(readFileSync(new URL("./flagsmith-model.json", import.meta.url), "utf8"));

/**
 * Chi-square test of the observed split against the configured one, for two
 * arms. Flagsmith 2.295.2 skips its own check for experiments created with a
 * rollout, because it reads the split from the environment default (0%).
 */
function sampleRatio(counts: Record<string, number>, shares: Record<string, number>): number | null {
  const arms = Object.entries(shares);
  const total = arms.reduce((sum, [arm]) => sum + (counts[arm] ?? 0), 0);
  if (arms.length !== 2 || total < 100) return null;
  const statistic = arms.reduce((sum, [arm, share]) => {
    const expected = total * share;
    return sum + ((counts[arm] ?? 0) - expected) ** 2 / expected;
  }, 0);
  return erfc(Math.sqrt(statistic / 2));
}

/** Complementary error function (Numerical Recipes approximation), for x >= 0. */
function erfc(x: number): number {
  const t = 1 / (1 + x / 2);
  const poly = [
    -1.26551223, 1.00002368, 0.37409196, 0.09678418, -0.18628806, 0.27886807, -1.13520398, 1.48851587,
    -0.82215223, 0.17087277,
  ].reduceRight((sum, coefficient) => coefficient + t * sum, 0);
  return t * Math.exp(-x * x + poly);
}

for (const experiment of experiments.filter((e) => e.status !== "created")) {
  const path = `experiments/${experiment.id}/results/`;
  const read = async () => (await api("GET", path)).body?.results;
  const before = (await read())?.as_of ?? null;
  const refresh = await api("POST", `${path}refresh/`);
  let results = await read();
  for (let attempt = 0; refresh.status < 300 && (results?.as_of ?? null) === before && attempt < 30; attempt++) {
    await sleep(2000);
    results = await read();
  }
  console.log(`\n${environment}: ${experiment.name} (${experiment.status}), as of ${results?.as_of ?? "never"}`);
  const payload = results?.payload;
  if (!payload) {
    console.log(`  No results yet (refresh answered ${refresh.status}).`);
    continue;
  }
  const feature = model.features.find((f: any) => f.name === experiment.feature?.name);
  const treatment: number = feature.variants[0].weight / 100;
  const counts = Object.fromEntries(
    Object.entries<any>(payload.metrics[0]?.variants ?? {}).map(([arm, s]) => [arm, s.n]),
  );
  const srm = sampleRatio(counts, { control: 1 - treatment, [feature.variants[0].key]: treatment });
  console.log(
    `  Sample ratio (our check): ${srm === null ? "under 100 identities" : `p = ${srm.toPrecision(3)}${srm < 0.001 ? "  MISMATCH, do not trust results" : "  ok"}`}`,
  );
  console.log(`  Flagsmith's own sample ratio value: ${payload.srm_p_value ?? "none"}`);
  const statsFor = (name: string) =>
    payload.metrics.find((m: any) => metricNames.get(m.metric_id)?.startsWith(name))?.variants;
  const time = statsFor("Task ms");
  const completed = statsFor("Challenge completed");
  for (const arm of Object.keys(time ?? {})) {
    if (!completed?.[arm]?.sum) continue;
    console.log(`  Mean seconds among finishers, ${arm}: ${(time[arm].sum / completed[arm].sum / 1000).toFixed(1)}`);
  }
  for (const metric of payload.metrics) {
    console.log(`  ${metricNames.get(metric.metric_id) ?? metric.metric_id}`);
    for (const [variant, stats] of Object.entries<any>(metric.variants)) {
      console.log(`    ${variant.padEnd(10)} n=${stats.n}  mean=${(stats.sum / stats.n).toFixed(3)}`);
    }
    for (const [variant, i] of Object.entries<any>(metric.inference ?? {})) {
      if (!i) continue;
      console.log(
        `    ${variant} vs control: lift ${percent(i.lift)} [${percent(i.ci_low)}, ${percent(i.ci_high)}], chance better ${percent(i.chance_to_win)}`, // Flagsmith's chance of moving the metric the good way
      );
    }
  }
}
