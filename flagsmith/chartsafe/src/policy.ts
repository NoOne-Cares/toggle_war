import { readFileSync } from "node:fs";
import { load } from "js-yaml";

export type ValueType = "string" | "number" | "boolean";
export interface FieldRule {
  type?: ValueType;
  pattern?: RegExp;
}
export interface EventRule {
  /** What the event's value may be. "none" removes it. */
  value: "none" | "number" | FieldRule;
}
export interface Policy {
  events: Map<string, EventRule>;
  traits: Map<string, FieldRule>;
  metadata: Set<string>;
}

type Raw = Record<string, unknown>;

function asObject(value: unknown, where: string): Raw {
  if (value === null || value === undefined) return {};
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Policy: ${where} must be a mapping`);
  }
  return value as Raw;
}

function parseRule(raw: unknown, where: string): FieldRule {
  const { type, pattern, ...rest } = asObject(raw, where);
  const unknown = Object.keys(rest);
  if (unknown.length) throw new Error(`Policy: unknown key ${unknown[0]} in ${where}`);
  if (type !== undefined && type !== "string" && type !== "number" && type !== "boolean") {
    throw new Error(`Policy: ${where}.type must be string, number or boolean`);
  }
  if (pattern !== undefined && typeof pattern !== "string") {
    throw new Error(`Policy: ${where}.pattern must be a string`);
  }
  // A rule with no constraint would allow any text at all: refuse it.
  if (type === undefined && pattern === undefined) {
    throw new Error(`Policy: ${where} needs a type or a pattern`);
  }
  if (type === "string" && pattern === undefined) {
    throw new Error(`Policy: ${where} allows free text; add a pattern`);
  }
  return {
    type,
    // Anchored, so a pattern must describe the whole value.
    pattern: pattern === undefined ? undefined : new RegExp(`^(?:${pattern})$`),
  };
}

export function parsePolicy(source: string): Policy {
  const doc = asObject(load(source), "the document");
  for (const key of Object.keys(doc)) {
    if (!["events", "traits", "metadata"].includes(key)) throw new Error(`Policy: unknown section ${key}`);
  }
  const events = new Map<string, EventRule>();
  for (const [name, raw] of Object.entries(asObject(doc.events, "events"))) {
    const value = asObject(raw, `events.${name}`).value ?? "none";
    events.set(name, {
      value: value === "none" || value === "number" ? value : parseRule(value, `events.${name}.value`),
    });
  }
  const traits = new Map<string, FieldRule>();
  for (const [name, raw] of Object.entries(asObject(doc.traits, "traits"))) {
    traits.set(name, parseRule(raw, `traits.${name}`));
  }
  const metadata = doc.metadata ?? [];
  if (!Array.isArray(metadata) || !metadata.every((m) => typeof m === "string")) {
    throw new Error("Policy: metadata must be a list of names");
  }
  return { events, traits, metadata: new Set(metadata as string[]) };
}

export const loadPolicy = (path: string): Policy => parsePolicy(readFileSync(path, "utf8"));
