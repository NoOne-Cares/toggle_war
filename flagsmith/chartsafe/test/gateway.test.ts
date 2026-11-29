import assert from "node:assert/strict";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createFlagsmithInstance } from "@flagsmith/flagsmith/isomorphic";
import { auditRow, emptySummary } from "../src/audit.ts";
import { detectPii } from "../src/pii.ts";
import { loadPolicy, parsePolicy } from "../src/policy.ts";
import { createPseudonymiser } from "../src/pseudonym.ts";
import { renderReport } from "../src/report.ts";
import { createGateway, MAX_BODY_BYTES } from "../src/server.ts";
import { Stats } from "../src/stats.ts";

interface Seen {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
  body: any;
}

const seen: Seen[] = [];
let upstreamStatus = 200;

// Stands in for Flagsmith: records what arrives and echoes identities back.
const upstream = createServer((req, res) => {
  let text = "";
  req.on("data", (chunk) => (text += chunk));
  req.on("end", () => {
    const body = text ? JSON.parse(text) : undefined;
    seen.push({ method: req.method!, url: req.url!, headers: req.headers, body });
    res.writeHead(upstreamStatus, { "content-type": "application/json" });
    if (req.url!.startsWith("/api/v1/identities/")) {
      res.end(JSON.stringify({ identifier: body?.identifier, traits: body?.traits ?? [], flags: [] }));
    } else res.end(JSON.stringify([]));
  });
});

const pseudonymise = createPseudonymiser("k".repeat(32));
const stats = new Stats();
const gateway = { server: undefined as Server | undefined, url: "" };

const listen = (server: Server) =>
  new Promise<string>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)),
  );

before(async () => {
  gateway.server = createGateway({
    upstream: await listen(upstream),
    policy: loadPolicy(new URL("../chartsafe.yml", import.meta.url).pathname.replace(/^\/([A-Z]:)/i, "$1")),
    pseudonymise,
    stats,
  });
  gateway.url = await listen(gateway.server);
});
beforeEach(() => {
  seen.length = 0;
  upstreamStatus = 200;
});
after(() => {
  gateway.server!.close();
  upstream.close();
});

const call = (path: string, init: RequestInit = {}) =>
  fetch(gateway.url + path, {
    ...init,
    headers: { "x-environment-key": "env", "content-type": "application/json", ...init.headers },
  });
const post = (path: string, body: unknown) => call(path, { method: "POST", body: JSON.stringify(body) });

const event = (over: Record<string, unknown> = {}) => ({
  event: "challenge_completed",
  identifier: "asha@example.com",
  timestamp: Date.now(),
  value: null,
  traits: { device: "mobile", email: "asha@example.com" },
  metadata: { sdk_version: "12.6.0" },
  ...over,
});

describe("events", () => {
  test("personal data never reaches Flagsmith", async () => {
    const response = await post("/api/v1/events", { events: [event({ page_url: "https://x/?phone=9876543210" })] });
    assert.equal(response.status, 200);
    const forwarded = JSON.stringify(seen[0]!.body);
    assert.doesNotMatch(forwarded, /asha|example\.com|9876543210|page_url/);
    assert.deepEqual(seen[0]!.body.events[0].traits, { device: "mobile" });
    assert.equal(seen[0]!.body.events[0].identifier, pseudonymise("asha@example.com"));
  });

  test("an allowed trait key holding personal data is removed", async () => {
    await post("/api/v1/events", { events: [event({ traits: { device: "a@b.com", plan: "enterprise" } })] });
    assert.equal(seen[0]!.body.events[0].traits, null);
  });

  test("unlisted events are dropped", async () => {
    await post("/api/v1/events", { events: [event({ event: "typed_patient_name" }), event()] });
    assert.deepEqual(seen[0]!.body.events.map((e: any) => e.event), ["challenge_completed"]);
  });

  test("a fully dropped batch is acknowledged without calling Flagsmith", async () => {
    const response = await post("/api/v1/events", { events: [event({ event: "nope" })] });
    assert.equal(response.status, 202);
    assert.equal(seen.length, 0);
  });

  test("values follow the event's rule", async () => {
    await post("/api/v1/events", {
      events: [
        event({ event: "task_ms", value: "8123" }),
        event({ event: "task_ms", value: "919876543210" }),
        event({ event: "wrong_tooth", value: "Asha Rao" }),
        event({ event: "$flag_exposure", feature_name: "tooth_chart_style", value: "three_d" }),
      ],
    });
    assert.deepEqual(seen[0]!.body.events.map((e: any) => e.value), ["8123", null, null, "three_d"]);
  });

  test("an oversized batch is refused", async () => {
    const response = await call("/api/v1/events", { method: "POST", body: "x".repeat(MAX_BODY_BYTES + 1) });
    assert.equal(response.status, 413);
    assert.equal(seen.length, 0);
  });

  test("invalid JSON is refused, not forwarded", async () => {
    const response = await call("/api/v1/events", { method: "POST", body: "{" });
    assert.equal(response.status, 400);
    assert.equal(seen.length, 0);
  });

  test("an upstream 403 passes through so SDKs stop sending", async () => {
    upstreamStatus = 403;
    assert.equal((await post("/api/v1/events", { events: [event()] })).status, 403);
  });
});

describe("identities and traits", () => {
  test("the same raw identifier maps to the same pseudonym everywhere", async () => {
    await call("/api/v1/identities/?identifier=user-1");
    await post("/api/v1/identities/", { identifier: "user-1", traits: [] });
    await post("/api/v1/traits/", { identity: { identifier: "user-1" }, trait_key: "device", trait_value: "mobile" });
    await post("/api/v1/events", { events: [event({ identifier: "user-1" })] });
    const expected = pseudonymise("user-1");
    assert.equal(new URL(seen[0]!.url, "http://x").searchParams.get("identifier"), expected);
    assert.equal(seen[1]!.body.identifier, expected);
    assert.equal(seen[2]!.body.identity.identifier, expected);
    assert.equal(seen[3]!.body.events[0].identifier, expected);
  });

  test("the caller gets its own identifier back", async () => {
    const response = await post("/api/v1/identities/", { identifier: "user-1" });
    assert.equal(((await response.json()) as any).identifier, "user-1");
  });

  test("only listed traits are forwarded", async () => {
    await post("/api/v1/identities/", {
      identifier: "u",
      traits: [
        { trait_key: "email", trait_value: "a@b.com" },
        { trait_key: "device", trait_value: "desktop" },
      ],
    });
    assert.deepEqual(seen[0]!.body.traits, [{ trait_key: "device", trait_value: "desktop" }]);
  });

  test("extra query parameters are not forwarded", async () => {
    await call("/api/v1/identities/?identifier=u&email=a@b.com");
    assert.doesNotMatch(seen[0]!.url, /email/);
  });

  test("credentials and addresses are not forwarded", async () => {
    await call("/api/v1/flags/", {
      headers: { authorization: "Token secret", cookie: "s=1", "x-forwarded-for": "1.2.3.4" },
    });
    for (const name of ["authorization", "cookie", "x-forwarded-for"]) {
      assert.equal(seen[0]!.headers[name], undefined);
    }
  });
});

describe("private routes", () => {
  for (const path of [
    "/",
    "/admin/",
    "/api/v1/projects/",
    "/api/v1/organisations/",
    "/api/v1/auth/login/",
    "/api/v1/environments/env/identities/",
    "/api/v1/environment-document/",
    "/api/v1/flags/../projects/",
    "/api/v1/traits/increment-value/",
    "/chartsafe/report",
  ]) {
    test(`${path} is not reachable`, async () => {
      assert.equal((await call(path)).status, 404);
      assert.equal(seen.length, 0);
    });
  }
});

describe("with the real Flagsmith JavaScript SDK", () => {
  test("identify and track leak nothing, and the SDK keeps working", async () => {
    const client = createFlagsmithInstance();
    await client.init({
      environmentID: "env",
      api: `${gateway.url}/api/v1/`,
      enableEvents: true,
      eventProcessorConfig: { eventsApiUrl: `${gateway.url}/api/` },
    });
    await client.identify("meera@clinic.test", { email: "meera@clinic.test", device: "mobile" });
    client.trackExposureEvent("tooth_chart_style", { value: "three_d" });
    client.trackEvent("challenge_completed");
    await client.flushEvents();
    await client.close(1000);

    const forwarded = JSON.stringify(seen.map((s) => [s.url, s.body]));
    assert.doesNotMatch(forwarded, /meera|clinic\.test/);
    const sent = seen.find((s) => s.url === "/api/v1/events")!.body.events;
    assert.deepEqual(sent.map((e: any) => e.event), ["$flag_exposure", "challenge_completed"]);
    assert.ok(sent.every((e: any) => e.identifier === pseudonymise("meera@clinic.test")));
    assert.equal(client.getContext().identity?.identifier, "meera@clinic.test");
  });
});

describe("policy, report and audit", () => {
  test("free-text rules are refused", () => {
    assert.throws(() => parsePolicy("traits:\n  name:\n    type: string"), /free text/);
    assert.throws(() => parsePolicy("traits:\n  name: {}"), /needs a type or a pattern/);
    assert.throws(() => parsePolicy("trait: {}"), /unknown section/);
  });

  test("patterns must match the whole value", () => {
    const rule = parsePolicy("traits:\n  d:\n    pattern: mobile|desktop").traits.get("d")!;
    assert.ok(!rule.pattern!.test("mobile and more"));
  });

  test("short keys are refused", () => {
    assert.throws(() => createPseudonymiser("short"), /at least 32/);
  });

  test("detectors", () => {
    assert.equal(detectPii("a@b.com"), "email");
    assert.equal(detectPii("+91 98765-43210"), "phone");
    assert.equal(detectPii("1234 5678 9012"), "national_id");
    assert.equal(detectPii("desktop"), null);
    assert.equal(detectPii(true), null);
  });

  test("the report shows names and counts, never values", () => {
    const s = new Stats();
    s.add("removed", "trait:<script>");
    s.add("removed", "trait:a@b.com");
    const html = renderReport(s);
    assert.doesNotMatch(html, /<script>|a@b\.com/);
    assert.match(html, /redacted name/);
  });

  test("audit counts personal data without keeping it", () => {
    const summary = emptySummary();
    auditRow(summary, {
      identifier: "a@b.com",
      value: null,
      traits: '{"phone":"9876543210"}',
      metadata: null,
    });
    auditRow(summary, { identifier: pseudonymise("a@b.com"), value: "three_d", traits: null, metadata: null });
    assert.equal(summary.events, 2);
    assert.equal(summary.rawIdentifiers, 1);
    assert.equal(summary.eventsWithPii, 1);
    assert.doesNotMatch(JSON.stringify([...summary.findings]), /9876543210|a@b/);
  });
});
