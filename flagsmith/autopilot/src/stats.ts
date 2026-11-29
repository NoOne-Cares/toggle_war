// Always-valid tests, so Autopilot can look at an experiment every 30 seconds
// without the false alarm rate growing with each look (the "peeking" problem).

/** Per-variant sample of one value per identity (e.g. conflicts per clinic). */
export interface Sample {
  n: number;
  sum: number;
  sumSquares: number;
}

export const sampleOf = (values: number[]): Sample => ({
  n: values.length,
  sum: values.reduce((a, b) => a + b, 0),
  sumSquares: values.reduce((a, b) => a + b * b, 0),
});

const mean = (s: Sample) => (s.n ? s.sum / s.n : 0);
const variance = (s: Sample) => (s.n > 1 ? Math.max(0, (s.sumSquares - (s.sum * s.sum) / s.n) / (s.n - 1)) : 0);

export interface SequentialResult {
  /** Variant mean minus control mean. */
  delta: number;
  controlMean: number;
  variantMean: number;
  /** Natural log of the mixture likelihood ratio. */
  logLambda: number;
  /** log(1/alpha): crossing it is significant at level alpha, at any look. */
  threshold: number;
  significant: boolean;
}

/**
 * Mixture sequential probability ratio test (mSPRT) for a difference in means,
 * normal approximation, with a N(0, tau^2) mixture over the true difference
 * (Johari et al., "Always Valid Inference"). tau is set relative to the pooled
 * standard deviation, so the test does not depend on the metric's units.
 */
export function msprt(control: Sample, variant: Sample, alpha: number, tauScale = 0.5): SequentialResult {
  const controlMean = mean(control);
  const variantMean = mean(variant);
  const delta = variantMean - controlMean;
  const threshold = Math.log(1 / alpha);
  if (control.n < 2 || variant.n < 2) {
    return { delta, controlMean, variantMean, logLambda: 0, threshold, significant: false };
  }
  const v = Math.max(variance(control) / control.n + variance(variant) / variant.n, 1e-12);
  const pooled = (variance(control) * (control.n - 1) + variance(variant) * (variant.n - 1)) / (control.n + variant.n - 2);
  const tau2 = Math.max(tauScale * tauScale * pooled, 1e-12);
  const logLambda = 0.5 * Math.log(v / (v + tau2)) + (tau2 * delta * delta) / (2 * v * (v + tau2));
  return { delta, controlMean, variantMean, logLambda, threshold, significant: logLambda >= threshold };
}

// Lanczos approximation of log Gamma.
const LANCZOS = [
  676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905,
  -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
];
export function logGamma(x: number): number {
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - logGamma(1 - x);
  x -= 1;
  let a = 0.99999999999980993;
  const t = x + 7.5;
  for (let i = 0; i < LANCZOS.length; i++) a += LANCZOS[i]! / (x + i + 1);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

export interface SrmResult {
  logBayesFactor: number;
  threshold: number;
  mismatch: boolean;
  observed: Record<string, number>;
  expected: Record<string, number>;
}

/**
 * Sequential sample ratio mismatch test (Lindon & Malek, 2022): a
 * Dirichlet-multinomial Bayes factor against the configured split. Valid at
 * every look, unlike a repeated chi-square test.
 */
export function srm(counts: Record<string, number>, split: Record<string, number>, alpha: number, concentration = 100): SrmResult {
  const keys = Object.keys(split);
  const threshold = Math.log(1 / alpha);
  const n = keys.reduce((a, k) => a + (counts[k] ?? 0), 0);
  let log = logGamma(concentration) - logGamma(concentration + n);
  for (const k of keys) {
    const p = split[k]!;
    const c = counts[k] ?? 0;
    if (p <= 0) {
      if (c > 0) return { logBayesFactor: Infinity, threshold, mismatch: true, observed: counts, expected: split };
      continue;
    }
    log += logGamma(concentration * p + c) - logGamma(concentration * p) - c * Math.log(p);
  }
  return { logBayesFactor: log, threshold, mismatch: log >= threshold, observed: counts, expected: split };
}
