// Plan features and Flagsmith flags together. Flagsmith is stubbed; no database
// is touched.
//
//   npx tsx --test tests/tenant-flags.test.ts
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, test } from "node:test";
import type { Request, RequestHandler } from "express";

const seen: { identifier: string; traits: { trait_key: string; trait_value: unknown }[] }[] = [];
let down = false;
let on = new Set<string>();

const flagsmith = createServer((req, res) => {
  let text = "";
  req.on("data", (chunk) => (text += chunk));
  req.on("end", () => {
    if (down) {
      res.writeHead(500);
      return res.end();
    }
    const body = JSON.parse(text);
    seen.push(body);
    const flags = ["kill_analytics", "analytics_v2_beta"].map((name, i) => ({
      feature: { id: i + 1, name },
      enabled: on.has(name),
      feature_state_value: null,
    }));
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ identifier: body.identifier, traits: body.traits, flags }));
  });
});

let requireFeature: (feature: "analytics") => RequestHandler;
let betaGate: RequestHandler;
let close: () => Promise<unknown>;
let org = 0;

before(async () => {
  await new Promise<void>((resolve) => flagsmith.listen(0, "127.0.0.1", resolve));
  // Set before the app modules load; existing .env values never override these.
  Object.assign(process.env, {
    FLAGSMITH_SERVER_KEY: "ser.test",
    FLAGSMITH_API_URL: `http://127.0.0.1:${(flagsmith.address() as AddressInfo).port}/api/v1/`,
    CONTROL_DATABASE_URL: "postgresql://u:p@127.0.0.1:1/x",
    TENANT_DB_ADMIN_URL: "postgresql://u:p@127.0.0.1:1/x",
    DEFAULT_TENANT_DATABASE_URL: "postgresql://u:p@127.0.0.1:1/x",
    JWT_SECRET: "test-only",
    // Never the configured Redis: the test must not reach real services.
    REDIS_URL: "redis://127.0.0.1:1",
  });
  ({ requireFeature } = await import("@/middlewares/require-feature"));
  const flags = await import("@/lib/tenant-flags");
  betaGate = flags.tenantFlags.requireFlag(flags.BETA_FLAGS.analyticsHighlights);
  const { redis } = await import("@/lib/redis");
  redis.on("error", () => {});
  const { controlDb } = await import("@/lib/control-prisma");
  close = async () => {
    redis.disconnect();
    await controlDb.$disconnect();
    await flags.tenantFlags.close();
  };
});
beforeEach(() => {
  seen.length = 0;
  down = false;
  on = new Set();
});
after(async () => {
  await close();
  flagsmith.close();
});

/** Runs one middleware and reports the status it ended with. */
function run(middleware: RequestHandler, features: string[]) {
  // A new organization each time, so no cached flags carry over.
  const req = {
    auth: { userId: "user-1", organizationId: `org-${++org}`, roles: [] },
    entitlements: { planCode: features.length ? "pro_plus" : "free", features },
  } as unknown as Request;
  return new Promise<number>((resolve) => {
    let status = 200;
    const res = {
      status(code: number) {
        status = code;
        return this;
      },
      json: () => resolve(status),
    };
    middleware(req, res as never, (error?: unknown) =>
      resolve(error ? (error as { statusCode: number }).statusCode : 200),
    );
  });
}

describe("plan features with Flagsmith", () => {
  test("a plan with the feature gets through", async () => {
    assert.equal(await run(requireFeature("analytics"), ["analytics"]), 200);
  });

  test("a flag cannot grant a feature the plan lacks", async () => {
    on = new Set(["analytics_v2_beta"]);
    assert.equal(await run(requireFeature("analytics"), []), 403);
    assert.equal(seen.length, 0);
  });

  test("the kill switch blocks an organization whose plan has the feature", async () => {
    on = new Set(["kill_analytics"]);
    assert.equal(await run(requireFeature("analytics"), ["analytics"]), 403);
  });

  test("during a Flagsmith outage the database decides", async () => {
    down = true;
    assert.equal(await run(requireFeature("analytics"), ["analytics"]), 200);
    assert.equal(await run(requireFeature("analytics"), []), 403);
  });

  test("a beta is closed unless Flagsmith opens it", async () => {
    assert.equal(await run(betaGate, ["analytics"]), 403);
    on = new Set(["analytics_v2_beta"]);
    assert.equal(await run(betaGate, ["analytics"]), 200);
    down = true;
    assert.equal(await run(betaGate, ["analytics"]), 403);
  });

  test("only the organization and its plan are sent", async () => {
    await run(requireFeature("analytics"), ["analytics"]);
    assert.equal(seen[0]!.identifier, `org:org-${org}`);
    assert.deepEqual(seen[0]!.traits, [{ trait_key: "plan", trait_value: "pro_plus" }]);
    assert.doesNotMatch(JSON.stringify(seen), /user-1/);
  });
});
