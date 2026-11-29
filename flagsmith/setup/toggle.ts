// Turns a flag on or off in one environment, for demos.
//   node --env-file=.env --env-file=.env.keys toggle.ts local smart_slots_fault on
const [environmentName, flag, state] = process.argv.slice(2);
if (!environmentName || !flag || (state !== "on" && state !== "off")) {
  console.error("Usage: toggle.ts <environment> <flag> on|off");
  process.exit(2);
}
const key = process.env[`CLIENT_KEY_${environmentName.toUpperCase().replace(/-/g, "_")}`];
if (!key) throw new Error(`No CLIENT_KEY for ${environmentName} in .env.keys`);
const base = process.env.FLAGSMITH_API_URL!.replace(/\/+$/, "") + "/api/v1/";
const call = async (method: string, path: string, body?: unknown) => {
  const response = await fetch(base + path, {
    method,
    headers: { Authorization: `Api-Key ${process.env.FLAGSMITH_API_KEY}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  return response.json() as Promise<any>;
};
const environment = await call("GET", `environments/${key}/`);
const features = await call("GET", `projects/${environment.project}/features/?search=${encodeURIComponent(flag)}`);
const feature = features.results.find((f: any) => f.name === flag);
if (!feature) throw new Error(`No flag ${flag}`);
const states = await call("GET", `environments/${key}/featurestates/?feature=${feature.id}`);
const current = states.results.find((s: any) => !s.feature_segment && !s.identity);
await call("PATCH", `environments/${key}/featurestates/${current.id}/`, { enabled: state === "on" });
console.log(`${flag} is ${state} in ${environmentName}`);
