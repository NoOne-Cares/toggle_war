import { readFileSync } from "node:fs";
import yaml from "js-yaml";
import type { Action, ExperimentConfig } from "./autopilot.ts";

export interface Config {
  alpha: number;
  intervalSeconds: number;
  experiments: ExperimentConfig[];
}

const ACTIONS: Action[] = ["complete_control", "pause", "kill_flag"];

export function loadConfig(path: string, env: NodeJS.ProcessEnv = process.env): Config {
  // Comment lines are dropped first, so a ${NAME} in a comment is not expanded.
  const text = readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("#"))
    .join("\n")
    .replace(/\$\{(\w+)\}/g, (_, name: string) => {
      const value = env[name];
      if (!value) throw new Error(`${path}: environment variable ${name} is not set`);
      return value;
    });
  const raw = yaml.load(text) as any;
  const alpha = Number(raw?.alpha ?? 0.05);
  if (!(alpha > 0 && alpha < 0.5)) throw new Error("alpha must be between 0 and 0.5");
  const experiments: ExperimentConfig[] = (raw?.experiments ?? []).map((e: any, i: number) => {
    const where = `experiments[${i}]`;
    for (const key of ["name", "environmentKey", "feature"]) {
      if (typeof e?.[key] !== "string" || !e[key]) throw new Error(`${where}.${key} is required`);
    }
    const action = e.action ?? "complete_control";
    if (!ACTIONS.includes(action)) throw new Error(`${where}.action must be one of ${ACTIONS.join(", ")}`);
    if (action === "kill_flag" && !e.killFlag) throw new Error(`${where}.killFlag is required for kill_flag`);
    const guardrails = (e.guardrails ?? []).map((g: any) => {
      if (typeof g?.event !== "string") throw new Error(`${where}.guardrails need an event`);
      if (g.worseWhen && g.worseWhen !== "higher" && g.worseWhen !== "lower") {
        throw new Error(`${where}.guardrails.worseWhen must be higher or lower`);
      }
      return { event: g.event, worseWhen: g.worseWhen ?? "higher" };
    });
    if (!guardrails.length && e.srm === false) throw new Error(`${where} watches nothing`);
    return {
      name: e.name,
      environmentKey: e.environmentKey,
      feature: e.feature,
      guardrails,
      srm: e.srm !== false,
      action,
      killFlag: e.killFlag,
      minPerVariant: Number(e.minPerVariant ?? 20),
    };
  });
  if (!experiments.length) throw new Error(`${path}: no experiments`);
  return { alpha, intervalSeconds: Number(raw?.intervalSeconds ?? 30), experiments };
}
