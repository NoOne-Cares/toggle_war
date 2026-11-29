import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, test } from "node:test";
import {
  checkOnce,
  resetActed,
  type Check,
  type Dependencies,
  type ExperimentConfig,
  type RunningExperiment,
  type Unit,
} from "../src/autopilot.ts";
import { loadConfig } from "../src/config.ts";
import { renderReport } from "../src/report.ts";

const config: ExperimentConfig = {
  name: "smart-slots",
  environmentKey: "env",
  feature: "smart_slots",
  guardrails: [{ event: "booking_conflict", worseWhen: "higher" }],
  srm: true,
  action: "complete_control",
  minPerVariant: 10,
};
const settings = { alpha: 0.05, dryRun: false };

const units = (variant: string, n: number, conflicts: (i: number) => number): Unit[] =>
  Array.from({ length: n }, (_, i) => ({ variant, counts: { booking_conflict: conflicts(i) } }));

const healthy = [...units("control", 80, (i) => (i % 10 === 0 ? 1 : 0)), ...units("v2", 20, (i) => (i % 10 === 0 ? 1 : 0))];
const harmful = [...units("control", 80, (i) => (i % 10 === 0 ? 1 : 0)), ...units("v2", 20, (i) => 2 + (i % 2))];

function fakes(data: Unit[], experiment: RunningExperiment | null = { id: 9, status: "running", split: { control: 0.8, v2: 0.2 } }) {
  const calls: string[] = [];
  const checks: Check[] = [];
  const deps: Dependencies = {
    getExperiment: async () => experiment,
    loadUnits: async () => data,
    act: async (_c, e, action) => {
      calls.push(action);
      if (experiment) experiment.status = "completed";
      return `experiment ${e.id} completed`;
    },
    record: (c) => checks.push(c),
    now: () => new Date("2026-11-29T10:00:00Z"),
  };
  return { deps, calls, checks };
}

beforeEach(resetActed);

describe("autopilot", () => {
  test("healthy experiment: checked, nothing done", async () => {
    const { deps, calls } = fakes(healthy);
    const check = await checkOnce(config, settings, deps);
    assert.equal(check.kind, "check");
    assert.deepEqual(calls, []);
  });

  test("a breached guardrail completes the experiment with control, once", async () => {
    const { deps, calls, checks } = fakes(harmful);
    const first = await checkOnce(config, settings, deps);
    assert.equal(first.kind, "breach");
    assert.match(first.reason!, /booking_conflict worse on v2/);
    assert.equal(first.action?.ok, true);
    const second = await checkOnce(config, settings, deps);
    assert.equal(second.kind, "skipped");
    assert.deepEqual(calls, ["complete_control"]);
    assert.equal(checks.length, 2);
  });

  test("still running after acting (kill_flag): acts only once", async () => {
    const experiment = { id: 11, status: "running", split: { control: 0.8, v2: 0.2 } };
    const { deps, calls } = fakes(harmful, experiment);
    deps.act = async (_c, _e, action) => {
      calls.push(action);
      return "kill switch on";
    };
    await checkOnce({ ...config, action: "kill_flag", killFlag: "kill_x" }, settings, deps);
    await checkOnce({ ...config, action: "kill_flag", killFlag: "kill_x" }, settings, deps);
    assert.deepEqual(calls, ["kill_flag"]);
  });

  test("dry run reports the breach and changes nothing", async () => {
    const { deps, calls } = fakes(harmful);
    const check = await checkOnce(config, { ...settings, dryRun: true }, deps);
    assert.equal(check.kind, "breach");
    assert.equal(check.action?.dryRun, true);
    assert.deepEqual(calls, []);
  });

  test("harm in the good direction is not a breach", async () => {
    const better = [...units("control", 80, () => 2), ...units("v2", 20, () => 0)];
    const { deps, calls } = fakes(better);
    const check = await checkOnce(config, settings, deps);
    assert.equal(check.kind, "check");
    assert.ok(check.guardrails![0]!.significant);
    assert.deepEqual(calls, []);
  });

  test("waits for enough identities in every variant", async () => {
    const few = [...units("control", 80, () => 0), ...units("v2", 5, () => 5)];
    const { deps, calls } = fakes(few);
    const check = await checkOnce(config, settings, deps);
    assert.equal(check.kind, "check");
    assert.match(check.reason!, /waiting/);
    assert.deepEqual(calls, []);
  });

  test("a traffic split mismatch is a breach", async () => {
    const skewed = [...units("control", 50, () => 0), ...units("v2", 50, () => 0)];
    const { deps, calls } = fakes(skewed);
    const check = await checkOnce(config, settings, deps);
    assert.equal(check.kind, "breach");
    assert.match(check.reason!, /traffic split/);
    assert.deepEqual(calls, ["complete_control"]);
  });

  test("Flagsmith or the warehouse unreachable: an error is recorded and nothing is done", async () => {
    const { deps, calls, checks } = fakes(harmful);
    deps.loadUnits = async () => {
      throw new Error("connect ECONNREFUSED");
    };
    const check = await checkOnce(config, settings, deps);
    assert.equal(check.kind, "error");
    assert.deepEqual(calls, []);
    assert.equal(checks.length, 1);
  });

  test("a failed action is recorded and retried on the next check", async () => {
    const { deps, calls } = fakes(harmful);
    let fail = true;
    deps.act = async (_c, _e, action) => {
      calls.push(action);
      if (fail) {
        fail = false;
        throw new Error("Flagsmith 503");
      }
      return "done";
    };
    const first = await checkOnce(config, settings, deps);
    assert.equal(first.action?.ok, false);
    const second = await checkOnce(config, settings, deps);
    assert.equal(second.action?.ok, true);
    assert.equal(calls.length, 2);
  });

  test("the report escapes text and marks the rollback", async () => {
    const { deps, checks } = fakes(harmful);
    await checkOnce({ ...config, name: "<script>x</script>" }, settings, deps);
    await checkOnce({ ...config, name: "<script>x</script>" }, settings, deps);
    const html = renderReport(checks);
    assert.ok(!html.includes("<script>x"));
    assert.match(html, /complete_control/);
  });
});

describe("config", () => {
  const write = (text: string) => {
    const file = join(mkdtempSync(join(tmpdir(), "autopilot-")), "autopilot.yml");
    writeFileSync(file, text);
    return file;
  };

  test("reads environment variables and defaults", () => {
    const file = write(
      "experiments:\n  - name: a\n    environmentKey: ${KEY}\n    feature: f\n    guardrails:\n      - event: e\n",
    );
    const loaded = loadConfig(file, { KEY: "abc" });
    assert.equal(loaded.experiments[0]!.environmentKey, "abc");
    assert.equal(loaded.experiments[0]!.action, "complete_control");
    assert.equal(loaded.alpha, 0.05);
  });

  test("rejects a missing variable, an unknown action and kill_flag without a flag", () => {
    const base = "experiments:\n  - name: a\n    environmentKey: ${KEY}\n    feature: f\n";
    assert.throws(() => loadConfig(write(base), {}), /KEY is not set/);
    assert.throws(() => loadConfig(write(base + "    action: delete_everything\n"), { KEY: "k" }), /action/);
    assert.throws(() => loadConfig(write(base + "    action: kill_flag\n"), { KEY: "k" }), /killFlag/);
  });
});
