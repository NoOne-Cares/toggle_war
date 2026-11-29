// One Autopilot check of one experiment: read the units, test every guardrail
// and the traffic split, and act at most once when one is breached.
import { msprt, sampleOf, srm, type SequentialResult, type SrmResult } from "./stats.ts";

export type Action = "complete_control" | "pause" | "kill_flag";

export interface GuardrailConfig {
  event: string;
  /** Which direction is harm. */
  worseWhen: "higher" | "lower";
}

export interface ExperimentConfig {
  name: string;
  environmentKey: string;
  /** The experiment's feature; Autopilot watches its running experiment. */
  feature: string;
  guardrails: GuardrailConfig[];
  srm: boolean;
  action: Action;
  /** For action kill_flag: the flag to turn on. */
  killFlag?: string;
  /** Don't judge until each variant has this many identities. */
  minPerVariant: number;
}

export interface Settings {
  alpha: number;
  dryRun: boolean;
}

/** One identity's variant and its guardrail event counts since first exposure. */
export interface Unit {
  variant: string;
  counts: Record<string, number>;
}

export interface RunningExperiment {
  id: number;
  status: string;
  /** Variant key to share of traffic, control included. */
  split: Record<string, number>;
}

export interface GuardrailVerdict extends SequentialResult {
  event: string;
  variant: string;
  n: { control: number; variant: number };
  harmful: boolean;
}

export interface Check {
  at: string;
  experiment: string;
  experimentId?: number;
  kind: "check" | "breach" | "skipped" | "error";
  reason?: string;
  units?: number;
  exposures?: Record<string, number>;
  guardrails?: GuardrailVerdict[];
  srm?: SrmResult;
  action?: { type: Action; dryRun: boolean; ok: boolean; detail?: string };
}

export interface Dependencies {
  getExperiment(config: ExperimentConfig): Promise<RunningExperiment | null>;
  loadUnits(config: ExperimentConfig, experimentId: number): Promise<Unit[]>;
  act(config: ExperimentConfig, experiment: RunningExperiment, action: Action): Promise<string>;
  record(check: Check): void;
  now(): Date;
}

export const CONTROL = "control";

export function judge(
  config: ExperimentConfig,
  experiment: RunningExperiment,
  units: Unit[],
  settings: Settings,
): { guardrails: GuardrailVerdict[]; srm?: SrmResult; exposures: Record<string, number>; enough: boolean } {
  const exposures: Record<string, number> = {};
  for (const unit of units) exposures[unit.variant] = (exposures[unit.variant] ?? 0) + 1;
  const variants = Object.keys(experiment.split).filter((k) => k !== CONTROL);
  const enough = [CONTROL, ...variants].every((k) => (exposures[k] ?? 0) >= config.minPerVariant);

  const values = (variant: string, event: string) =>
    units.filter((u) => u.variant === variant).map((u) => u.counts[event] ?? 0);

  const guardrails: GuardrailVerdict[] = [];
  for (const guardrail of config.guardrails) {
    const control = sampleOf(values(CONTROL, guardrail.event));
    for (const variant of variants) {
      const treated = sampleOf(values(variant, guardrail.event));
      const result = msprt(control, treated, settings.alpha);
      const worse = guardrail.worseWhen === "higher" ? result.delta > 0 : result.delta < 0;
      guardrails.push({
        ...result,
        event: guardrail.event,
        variant,
        n: { control: control.n, variant: treated.n },
        harmful: enough && result.significant && worse,
      });
    }
  }
  const split = config.srm ? srm(exposures, experiment.split, settings.alpha) : undefined;
  return { guardrails, srm: split, exposures, enough };
}

/** Experiments Autopilot has already acted on, so it acts once only. */
const acted = new Set<number>();
export const resetActed = () => acted.clear();

export async function checkOnce(config: ExperimentConfig, settings: Settings, deps: Dependencies): Promise<Check> {
  const base = { at: deps.now().toISOString(), experiment: config.name };
  let check: Check;
  try {
    const experiment = await deps.getExperiment(config);
    if (!experiment || experiment.status !== "running") {
      check = { ...base, kind: "skipped", reason: experiment ? `experiment is ${experiment.status}` : "no experiment" };
      deps.record(check);
      return check;
    }
    const units = await deps.loadUnits(config, experiment.id);
    const verdict = judge(config, experiment, units, settings);
    const breached = verdict.guardrails.filter((g) => g.harmful);
    const srmBreach = verdict.enough && verdict.srm?.mismatch === true;
    check = {
      ...base,
      experimentId: experiment.id,
      kind: breached.length || srmBreach ? "breach" : "check",
      units: units.length,
      exposures: verdict.exposures,
      guardrails: verdict.guardrails,
      srm: verdict.srm,
      ...(!verdict.enough && { reason: `waiting for ${config.minPerVariant} identities per variant` }),
    };
    if (check.kind === "breach") {
      check.reason = [
        ...breached.map((g) => `${g.event} worse on ${g.variant}`),
        ...(srmBreach ? ["traffic split mismatch"] : []),
      ].join("; ");
      if (!acted.has(experiment.id)) {
        if (settings.dryRun) {
          check.action = { type: config.action, dryRun: true, ok: true, detail: "dry run: nothing changed" };
        } else {
          try {
            const detail = await deps.act(config, experiment, config.action);
            acted.add(experiment.id);
            check.action = { type: config.action, dryRun: false, ok: true, detail };
          } catch (error) {
            check.action = { type: config.action, dryRun: false, ok: false, detail: String(error) };
          }
        }
      }
    }
  } catch (error) {
    // Never act on what can't be read.
    check = { ...base, kind: "error", reason: error instanceof Error ? error.message : String(error) };
  }
  deps.record(check);
  return check;
}
