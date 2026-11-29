// SIMULATED traffic, for checking the pipeline. Only ever points at the
// simulation environments; it refuses the production key.
//
//   node --env-file=.env.keys simulate.ts aa       identical behaviour in both variants
//   node --env-file=.env.keys simulate.ts effect   a known planted difference
import { Flagsmith } from "@flagsmith/nodejs";

const scenario = process.argv[2];
if (scenario !== "aa" && scenario !== "effect") {
  console.error("usage: simulate.ts <aa|effect> [users]");
  process.exit(1);
}
const users = Number(process.argv[3] ?? 400);
const key = process.env[`SERVER_KEY_SIMULATION_${scenario.toUpperCase()}`];
if (!key || key === process.env.SERVER_KEY_PRODUCTION) {
  console.error("Missing the simulation server key. Run seed.ts first.");
  process.exit(1);
}
const gateway = (process.env.CHARTSAFE_URL ?? "http://localhost:8787").replace(/\/$/, "");

/** Seeded generator (mulberry32), so a run can be repeated exactly. */
function random(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const next = random(scenario === "aa" ? 1 : 2);

const behaviour = {
  control: { completion: 0.7, wrongTap: 0.3, meanMs: 9000 },
  // Planted only in the "effect" scenario.
  three_d: scenario === "effect" ? { completion: 0.5, wrongTap: 0.15, meanMs: 12000 } : undefined,
};

const client = new Flagsmith({
  environmentKey: key,
  apiUrl: `${gateway}/api/v1/`,
  enableEvents: true,
  eventProcessorConfig: { eventsApiUrl: `${gateway}/api/`, maxBuffer: 200 },
});

const counts: Record<string, number> = {};
for (let i = 0; i < users; i++) {
  const identifier = `sim-${scenario}-${i}`;
  const flag = await client.getExperimentFlag("tooth_chart_style", identifier);
  const variant = ("variant" in flag ? flag.variant : undefined) ?? "none";
  counts[variant] = (counts[variant] ?? 0) + 1;
  const profile = (variant === "three_d" && behaviour.three_d) || behaviour.control;
  if (next() < profile.wrongTap) client.trackEvent("wrong_tooth", { identifier });
  if (next() < profile.completion) {
    client.trackEvent("challenge_completed", { identifier });
    client.trackEvent("task_ms", { identifier, value: Math.round(profile.meanMs * (0.6 + next() * 0.8)) });
  } else {
    client.trackEvent("challenge_abandoned", { identifier });
  }
}
await client.flushEvents();
await client.close();
console.log(`SIMULATED ${users} users (${scenario}). Variants served:`, counts);
