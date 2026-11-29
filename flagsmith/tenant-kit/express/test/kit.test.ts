import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, test } from "node:test";
import express from "express";
import { createTenantFlags, FLAG_OFF_CODE } from "../src/index.ts";

const requests: any[] = [];
let down = false;

// Stands in for Flagsmith: "beta" is on for the pro plan only.
const flagsmith = createServer((req, res) => {
  let text = "";
  req.on("data", (chunk) => (text += chunk));
  req.on("end", () => {
    if (down) {
      res.writeHead(500);
      return res.end();
    }
    const body = JSON.parse(text);
    requests.push(body);
    const plan = body.traits?.find((t: any) => t.trait_key === "plan")?.trait_value;
    const flag = (id: number, name: string, enabled: boolean) => ({
      feature: { id, name },
      enabled,
      feature_state_value: null,
    });
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        identifier: body.identifier,
        traits: body.traits,
        flags: [flag(1, "beta", plan === "pro"), flag(2, "kill_reports", body.identifier === "org:killed")],
      }),
    );
  });
});

const url = (server: { address(): unknown }) =>
  `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

let flags: ReturnType<typeof createTenantFlags>;
let app: ReturnType<ReturnType<typeof express>["listen"]>;

const resolveTenant = (req: express.Request) => {
  const id = req.header("x-org");
  return id ? { id, traits: { plan: req.header("x-plan") ?? "free" } } : null;
};

before(async () => {
  await new Promise<void>((resolve) => flagsmith.listen(0, "127.0.0.1", resolve));
  flags = createTenantFlags({
    environmentKey: "ser.test",
    apiUrl: `${url(flagsmith)}/api/v1/`,
    resolveTenant,
    timeoutMs: 1000,
  });
  const server = express();
  const ok: express.RequestHandler = (_req, res) => void res.json({ ok: true });
  server.get("/beta", flags.requireFlag("beta"), ok);
  server.get("/unknown", flags.requireFlag("not_created", { fallback: true }), ok);
  server.get("/reports", flags.killSwitch("kill_reports"), ok);
  await new Promise<void>((resolve) => (app = server.listen(0, "127.0.0.1", resolve)));
});
beforeEach(() => {
  requests.length = 0;
  down = false;
});
after(async () => {
  app.close();
  flagsmith.close();
  await flags.close();
});

const get = (path: string, org?: string, plan?: string) =>
  fetch(url(app) + path, {
    headers: { ...(org && { "x-org": org }), ...(plan && { "x-plan": plan }) },
  });

describe("tenant flags", () => {
  test("the organisation is the identity", async () => {
    assert.equal((await get("/beta", "a", "pro")).status, 200);
    assert.equal(requests[0].identifier, "org:a");
    assert.deepEqual(requests[0].traits, [{ trait_key: "plan", trait_value: "pro" }]);
  });

  test("a tenant without the flag is refused", async () => {
    const response = await get("/beta", "b", "free");
    assert.equal(response.status, 403);
    assert.equal(((await response.json()) as any).details.code, FLAG_OFF_CODE);
  });

  test("no tenant is refused", async () => {
    assert.equal((await get("/beta")).status, 403);
    assert.equal(requests.length, 0);
  });

  test("a tenant's flags are cached", async () => {
    await get("/beta", "c", "pro");
    await get("/beta", "c", "pro");
    assert.equal(requests.length, 1);
  });

  test("a plan change is picked up at once", async () => {
    assert.equal((await get("/beta", "d", "free")).status, 403);
    assert.equal((await get("/beta", "d", "pro")).status, 200);
  });

  test("a flag Flagsmith doesn't have uses the fallback", async () => {
    assert.equal((await get("/unknown", "e")).status, 200);
  });

  test("a kill switch blocks only when on", async () => {
    assert.equal((await get("/reports", "f")).status, 200);
    assert.equal((await get("/reports", "killed")).status, 403);
  });

  test("an outage falls back: gated stays closed, kill switch stays open", async () => {
    down = true;
    assert.equal((await get("/beta", "g", "pro")).status, 403);
    assert.equal((await get("/reports", "h")).status, 200);
  });

  test("without a key everything uses its fallback", async () => {
    const off = createTenantFlags({ resolveTenant });
    const set = await off.forTenant({ id: "x" });
    assert.equal(set.source, "fallback");
    assert.equal(set.enabled("beta"), false);
    assert.equal(set.enabled("beta", true), true);
  });
});
