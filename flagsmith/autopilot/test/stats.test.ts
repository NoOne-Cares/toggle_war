import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { logGamma, msprt, srm, type Sample } from "../src/stats.ts";

// Seeded generator, so these runs are repeatable.
function generator(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Poisson draw (Knuth): guardrail counts per identity. */
function poisson(random: () => number, rate: number) {
  const limit = Math.exp(-rate);
  let k = 0;
  let p = random();
  while (p > limit) {
    k++;
    p *= random();
  }
  return k;
}

const add = (s: Sample, v: number) => {
  s.n++;
  s.sum += v;
  s.sumSquares += v * v;
};

/** One experiment checked after every `every` identities per arm. True if it ever tripped. */
function run(seed: number, controlRate: number, variantRate: number, perArm: number, every: number, alpha: number) {
  const random = generator(seed);
  const control: Sample = { n: 0, sum: 0, sumSquares: 0 };
  const variant: Sample = { n: 0, sum: 0, sumSquares: 0 };
  for (let i = 1; i <= perArm; i++) {
    add(control, poisson(random, controlRate));
    add(variant, poisson(random, variantRate));
    if (i % every === 0 && i >= 20 && msprt(control, variant, alpha).significant) return i;
  }
  return 0;
}

describe("mSPRT", () => {
  test("A/A: false alarms stay under alpha across 1,000 runs, checked 50 times each", () => {
    let alarms = 0;
    for (let seed = 1; seed <= 1000; seed++) if (run(seed, 0.3, 0.3, 1000, 20, 0.05)) alarms++;
    assert.ok(alarms / 1000 <= 0.05, `false alarm rate ${alarms / 1000}`);
  });

  test("a planted harm (0.3 → 1.0 conflicts per clinic) trips quickly", () => {
    let caught = 0;
    const when: number[] = [];
    for (let seed = 1; seed <= 200; seed++) {
      const at = run(seed, 0.3, 1.0, 400, 5, 0.05);
      if (at) {
        caught++;
        when.push(at);
      }
    }
    assert.ok(caught >= 196, `caught ${caught}/200`);
    when.sort((a, b) => a - b);
    assert.ok(when[Math.floor(when.length / 2)]! <= 60, `median ${when[Math.floor(when.length / 2)]}`);
  });

  test("too few identities never trips", () => {
    const one = { n: 1, sum: 5, sumSquares: 25 };
    assert.equal(msprt(one, one, 0.05).significant, false);
  });

  test("a guardrail that never fires in either arm is not significant", () => {
    const zeros = { n: 50, sum: 0, sumSquares: 0 };
    assert.equal(msprt(zeros, zeros, 0.05).significant, false);
  });
});

describe("sequential SRM", () => {
  test("log Gamma matches known values", () => {
    assert.ok(Math.abs(logGamma(5) - Math.log(24)) < 1e-9);
    assert.ok(Math.abs(logGamma(0.5) - 0.5 * Math.log(Math.PI)) < 1e-9);
  });

  test("an 80/20 split served as 80/20 passes; served as 50/50 is flagged", () => {
    const split = { control: 0.8, v2: 0.2 };
    assert.equal(srm({ control: 800, v2: 200 }, split, 0.05).mismatch, false);
    assert.equal(srm({ control: 100, v2: 100 }, split, 0.05).mismatch, true);
  });

  test("A/A: no more than alpha false alarms over repeated looks", () => {
    let alarms = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const random = generator(seed);
      const counts = { control: 0, v2: 0 };
      for (let i = 1; i <= 2000; i++) {
        counts[random() < 0.8 ? "control" : "v2"]++;
        if (i % 50 === 0 && srm(counts, { control: 0.8, v2: 0.2 }, 0.05).mismatch) {
          alarms++;
          break;
        }
      }
    }
    assert.ok(alarms / 300 <= 0.05, `false alarm rate ${alarms / 300}`);
  });
});
