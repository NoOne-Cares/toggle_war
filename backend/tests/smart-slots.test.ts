// Smart Slots end to end against LOCAL databases and Redis, with Flagsmith
// stubbed: the engine each clinic gets, the shadow events, the planted fault,
// Flagsmith being down, and parallel bookings never double-booking.
//
//   set -a; . <local env file>; set +a
//   npx tsx --test tests/smart-slots.test.ts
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

let engine: "control" | "v2" = "v2";
let fault = false;
let down = false;
const events: { event: string; identifier: string; value?: string | number }[] = [];

const flagsmith = createServer((req, res) => {
  let text = "";
  req.on("data", (chunk) => (text += chunk));
  req.on("end", () => {
    const body = text ? JSON.parse(text) : {};
    if (req.url!.includes("events")) {
      events.push(...body.events);
      res.writeHead(202, { "content-type": "application/json" });
      return res.end("{}");
    }
    if (down) {
      res.writeHead(500);
      return res.end();
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        identifier: body.identifier,
        traits: [],
        flags: [
          { feature: { id: 1, name: "demo_signups_enabled" }, enabled: true, feature_state_value: null },
          {
            feature: { id: 2, name: "demo_first_screen" },
            enabled: true,
            feature_state_value: "empty",
            variant: "control",
            metadata: { experiment: { id: 9, name: "demo", in_experiment: false } },
          },
          {
            feature: { id: 3, name: "smart_slots" },
            enabled: true,
            feature_state_value: engine === "v2" ? "v2" : "v1",
            variant: engine,
            metadata: { experiment: { id: 10, name: "slots", in_experiment: true } },
          },
          { feature: { id: 4, name: "smart_slots_fault" }, enabled: fault, feature_state_value: null },
        ],
      }),
    );
  });
});

let base = "";
let server: Server;
let close: () => Promise<void>;
let address = 0;
const nextAddress = () => `10.${(process.pid + 7) % 250}.${Date.now() % 250}.${++address}`;

before(async () => {
  await new Promise<void>((resolve) => flagsmith.listen(0, "127.0.0.1", resolve));
  Object.assign(process.env, {
    FLAGSMITH_SERVER_KEY: "ser.test",
    FLAGSMITH_API_URL: `http://127.0.0.1:${(flagsmith.address() as AddressInfo).port}/api/v1/`,
    FLAGSMITH_CACHE_SECONDS: "0",
  });
  const { app } = await import("@/app");
  const { experiments } = await import("@/lib/tenant-flags/experiments");
  const { controlDb } = await import("@/lib/control-prisma");
  const { redis } = await import("@/lib/redis");
  close = async () => {
    await experiments.close();
    await controlDb.$disconnect();
    redis.disconnect();
  };
  await new Promise<void>((resolve) => (server = app.listen(0, "127.0.0.1", () => resolve())));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});
beforeEach(() => {
  engine = "v2";
  fault = false;
  down = false;
});
after(async () => {
  server.close();
  await close();
  flagsmith.close();
  setTimeout(() => process.exit(), 500).unref();
});

// Two days ahead, so the clinic's whole day is in the future whatever the time now.
const date = new Date(Date.now() + 2 * 24 * 60 * 60_000).toISOString().slice(0, 10);
let phone = 0;

async function clinic() {
  const response = await fetch(`${base}/demo/start`, { method: "POST", headers: { "x-forwarded-for": nextAddress() } });
  assert.equal(response.status, 201, await response.clone().text());
  const { data } = (await response.json()) as any;
  const book = async (startTime?: string) => {
    const r = await fetch(`${base}/appointments`, {
      method: "POST",
      headers: { authorization: `Bearer ${data.accessToken}`, "content-type": "application/json" },
      body: JSON.stringify({
        doctorId: data.user.id,
        date,
        ...(startTime && { startTime }),
        durationMinutes: 30,
        firstName: "Test",
        lastName: "Slots",
        phone: `+9199${String(Date.now() % 1e6).padStart(6, "0")}${++phone}`,
      }),
    });
    return { status: r.status, body: (await r.json()) as any };
  };
  return { id: data.user.organizationId as string, book };
}

const eventsFor = (id: string) => events.filter((e) => e.identifier === `org:${id}`);
async function waitFor(check: () => boolean) {
  for (let i = 0; i < 150 && !check(); i++) await new Promise((r) => setTimeout(r, 100));
}

describe("smart slots", () => {
  test("v2 fills the gap before a booking made for a set time; v1 would not", async () => {
    const c = await clinic();
    const first = await c.book();
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.equal(first.body.data.slotEngine, "v2");
    assert.equal((await c.book("12:00")).status, 201);

    const next = await c.book();
    assert.equal(next.status, 201);
    // Straight after the first booking, not after 12:00.
    assert.equal(next.body.data.startsAt, first.body.data.endsAt);

    await waitFor(() => eventsFor(c.id).some((e) => e.event === "slot_differs"));
    const names = eventsFor(c.id).map((e) => e.event);
    assert.ok(names.includes("$flag_exposure"), names.join());
    assert.ok(names.includes("slot_differs"), names.join());
    assert.ok(eventsFor(c.id).some((e) => e.event === "gap_minutes" && Number.isFinite(Number(e.value))));
  });

  test("control clinics keep v1, while v2 still runs in the shadow", async () => {
    engine = "control";
    const c = await clinic();
    const first = await c.book();
    assert.equal((await c.book("12:00")).status, 201);
    const next = await c.book();
    assert.equal(next.body.data.slotEngine, "v1");
    assert.notEqual(next.body.data.startsAt, first.body.data.endsAt);
    await waitFor(() => eventsFor(c.id).some((e) => e.event === "slot_differs"));
    assert.ok(eventsFor(c.id).some((e) => e.event === "slot_differs"));
  });

  test("Flagsmith down: every clinic is served v1", async () => {
    const c = await clinic();
    down = true;
    const booked = await c.book();
    assert.equal(booked.status, 201);
    assert.equal(booked.body.data.slotEngine, "v1");
  });

  test("the planted fault is refused by the database and recorded as a conflict", async () => {
    const c = await clinic();
    assert.equal((await c.book()).status, 201);
    fault = true;
    const booked = await c.book();
    assert.equal(booked.status, 409);
    await waitFor(() => eventsFor(c.id).some((e) => e.event === "booking_conflict"));
    assert.ok(eventsFor(c.id).some((e) => e.event === "booking_conflict"));
  });

  test("parallel bookings on v2 never double-book a doctor", async () => {
    const c = await clinic();
    const results = await Promise.all(Array.from({ length: 10 }, () => c.book()));
    const booked = results.filter((r) => r.status === 201).map((r) => r.body.data);
    assert.ok(booked.length >= 1, JSON.stringify(results.map((r) => r.status)));
    assert.ok(results.every((r) => r.status === 201 || r.status === 409));
    const ranges = booked.map((a) => [Date.parse(a.startsAt), Date.parse(a.endsAt)]).sort((a, b) => a[0]! - b[0]!);
    for (let i = 1; i < ranges.length; i++) assert.ok(ranges[i]![0]! >= ranges[i - 1]![1]!, "overlap");
  });
});
