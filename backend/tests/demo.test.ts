// Instant demo clinics, end to end against LOCAL databases and Redis, with
// Flagsmith stubbed. It creates and deletes organizations, so it refuses to run
// against anything that isn't on localhost.
//
//   set -a; . <local env file>; set +a
//   npx tsx --test tests/demo.test.ts
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, test } from "node:test";

for (const name of ["CONTROL_DATABASE_URL", "DEFAULT_TENANT_DATABASE_URL", "REDIS_URL"]) {
  const value = process.env[name];
  if (!value || !["localhost", "127.0.0.1"].includes(new URL(value).hostname)) {
    throw new Error(`${name} must point at localhost to run this test`);
  }
}

let switchedOn = true;
let variant: "control" | "sample_day" = "control";
const events: { event: string; identifier: string }[] = [];

const flagsmith = createServer((req, res) => {
  let text = "";
  req.on("data", (chunk) => (text += chunk));
  req.on("end", () => {
    const body = text ? JSON.parse(text) : {};
    res.writeHead(req.url!.includes("events") ? 202 : 200, { "content-type": "application/json" });
    if (req.url!.includes("events")) {
      events.push(...body.events);
      return res.end("{}");
    }
    res.end(
      JSON.stringify({
        identifier: body.identifier,
        traits: [],
        flags: [
          { feature: { id: 1, name: "demo_signups_enabled" }, enabled: switchedOn, feature_state_value: null },
          {
            feature: { id: 2, name: "demo_first_screen" },
            enabled: true,
            feature_state_value: variant === "control" ? "empty" : "sample_day",
            variant,
            metadata: { experiment: { id: 9, name: "demo", in_experiment: true } },
          },
        ],
      }),
    );
  });
});

let base = "";
let server: Server;
let modules: {
  demoService: typeof import("@/modules/demo/demo.service").demoService;
  demoOrgs: typeof import("@/modules/auth/demo-organization.service").demoOrganizationService;
  controlDb: typeof import("@/lib/control-prisma").controlDb;
  experiments: typeof import("@/lib/tenant-flags/experiments").experiments;
  redis: typeof import("@/lib/redis").redis;
};
let address = 0;
const nextAddress = () => `10.${process.pid % 250}.${Date.now() % 250}.${++address}`;

before(async () => {
  await new Promise<void>((resolve) => flagsmith.listen(0, "127.0.0.1", resolve));
  Object.assign(process.env, {
    FLAGSMITH_SERVER_KEY: "ser.test",
    FLAGSMITH_API_URL: `http://127.0.0.1:${(flagsmith.address() as AddressInfo).port}/api/v1/`,
    FLAGSMITH_CACHE_SECONDS: "0",
  });
  const { app } = await import("@/app");
  modules = {
    demoService: (await import("@/modules/demo/demo.service")).demoService,
    demoOrgs: (await import("@/modules/auth/demo-organization.service")).demoOrganizationService,
    controlDb: (await import("@/lib/control-prisma")).controlDb,
    experiments: (await import("@/lib/tenant-flags/experiments")).experiments,
    redis: (await import("@/lib/redis")).redis,
  };
  await new Promise<void>((resolve) => (server = app.listen(0, "127.0.0.1", () => resolve())));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});
beforeEach(() => {
  switchedOn = true;
  variant = "control";
});
after(async () => {
  server.close();
  await modules.experiments.close();
  await modules.controlDb.$disconnect();
  modules.redis.disconnect();
  flagsmith.close();
  // Queue connections opened by imported modules would keep the process alive.
  setTimeout(() => process.exit(), 500).unref();
});

const start = (ip = nextAddress()) =>
  fetch(`${base}/demo/start`, { method: "POST", headers: { "x-forwarded-for": ip } });

async function open() {
  const response = await start();
  assert.equal(response.status, 201, await response.clone().text());
  const { data } = (await response.json()) as any;
  const get = async (path: string) => {
    const r = await fetch(base + path, { headers: { authorization: `Bearer ${data.accessToken}` } });
    return { status: r.status, body: (await r.json()) as any };
  };
  return { id: data.user.organizationId as string, token: data.accessToken as string, get };
}

const eventsFor = (id: string) => events.filter((e) => e.identifier === `org:${id}`).map((e) => e.event);

async function waitFor(check: () => boolean) {
  for (let i = 0; i < 150 && !check(); i++) await new Promise((r) => setTimeout(r, 100));
}

describe("instant demo", () => {
  test("is refused while the Flagsmith switch is off, creating nothing", async () => {
    switchedOn = false;
    const before = await modules.demoOrgs.count();
    const response = await start();
    assert.equal(response.status, 403);
    assert.equal(((await response.json()) as any).details.code, "DEMO_UNAVAILABLE");
    assert.equal(await modules.demoOrgs.count(), before);
  });

  test("is limited per address", async () => {
    process.env.DEMO_STARTS_PER_HOUR = "1";
    switchedOn = false; // refused starts count too, and create nothing
    const ip = nextAddress();
    assert.equal((await start(ip)).status, 403);
    assert.equal((await start(ip)).status, 429);
    delete process.env.DEMO_STARTS_PER_HOUR;
  });

  test("the empty variant opens a clinic with no patients", async () => {
    const demo = await open();
    assert.equal((await demo.get("/patients")).body.data.length, 0);
  });

  test("sample day books patients, isolated from other demos, and tracks real actions only", async () => {
    variant = "sample_day";
    const a = await open();
    const b = await open();
    const patients = (await a.get("/patients")).body.data;
    assert.equal(patients.length, 6);

    // Seeding and loading lists are not actions.
    const other = (await b.get("/patients")).body.data[0];
    // A demo cannot read another demo's patient.
    assert.equal((await a.get(`/patients/${other.id}`)).status, 404);
    assert.equal((await a.get(`/patients/${patients[0].id}`)).status, 200);

    await waitFor(() => eventsFor(a.id).includes("first_action"));
    assert.deepEqual(eventsFor(a.id), ["$flag_exposure", "first_action"]);
    assert.deepEqual(eventsFor(b.id), ["$flag_exposure"]);
  });

  test("cleanup deletes expired demos and never a real organization", async () => {
    variant = "sample_day";
    const demo = await open();
    const real = await modules.controlDb.organization.findMany({
      where: { NOT: { slug: { startsWith: "demo-try-" } } },
      select: { id: true },
    });

    await modules.demoService.purgeExpired(new Date());
    assert.ok(await modules.controlDb.organization.findUnique({ where: { id: demo.id } }), "new demo kept");

    await modules.demoService.purgeExpired(new Date(Date.now() + 25 * 60 * 60 * 1000));
    assert.equal(await modules.controlDb.organization.findUnique({ where: { id: demo.id } }), null);
    assert.equal(await modules.demoOrgs.count(), 0);
    assert.equal(
      await modules.controlDb.organization.count({ where: { id: { in: real.map((o) => o.id) } } }),
      real.length,
    );
  });

  test("removing a real organization is refused", async () => {
    const real = await modules.controlDb.organization.findFirst({
      where: { NOT: { slug: { startsWith: "demo-try-" } } },
    });
    assert.ok(real, "needs at least one non-demo organization locally");
    await assert.rejects(modules.demoOrgs.remove(real.id), /not a demo/);
  });
});
