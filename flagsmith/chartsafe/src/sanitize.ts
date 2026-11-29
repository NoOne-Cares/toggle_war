import { detectPii } from "./pii.ts";
import type { FieldRule, Policy } from "./policy.ts";
import type { Pseudonymise } from "./pseudonym.ts";
import type { Stats } from "./stats.ts";

export const EXPOSURE_EVENT = "$flag_exposure";
// Flag names and variant keys are developer-chosen identifiers.
const FEATURE_NAME = /^[A-Za-z0-9_-]{1,150}$/;
const VARIANT_KEY = /^[A-Za-z0-9_-]{1,64}$/;
const SDK_VERSION = /^[A-Za-z0-9._/-]{1,64}$/;
// Bounded length keeps phone numbers and ID numbers out of "numeric" values.
const SHORT_NUMBER = /^-?\d{1,9}(\.\d{1,6})?$/;

export interface Context {
  policy: Policy;
  pseudonymise: Pseudonymise;
  stats: Stats;
}

export class BadRequest extends Error {}

type Json = Record<string, unknown>;

export function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function matches(value: unknown, rule: FieldRule): boolean {
  if (!["string", "number", "boolean"].includes(typeof value)) return false;
  if (rule.type && typeof value !== rule.type) return false;
  return !rule.pattern || rule.pattern.test(String(value));
}

/** Whether a trait may be stored. A null value deletes a trait, so it passes. */
function allowTrait(ctx: Context, key: string, value: unknown): boolean {
  const rule = ctx.policy.traits.get(key);
  if (!rule) {
    ctx.stats.add("removed", `trait:${key}`);
    return false;
  }
  if (value === null) return true;
  const pii = detectPii(value);
  if (pii || !matches(value, rule)) {
    ctx.stats.add("removed", `trait:${key} (${pii ?? "rule mismatch"})`);
    return false;
  }
  ctx.stats.add("passed", `trait:${key}`);
  return true;
}

export function pseudonymiseIdentifier(ctx: Context, identifier: unknown): string {
  if (typeof identifier !== "string" || identifier === "") {
    throw new BadRequest("identifier must be a non-empty string");
  }
  return ctx.pseudonymise(identifier);
}

/** [{trait_key, trait_value}] as sent to the identities endpoint. */
function sanitizeTraitList(ctx: Context, traits: unknown): Json[] {
  if (!Array.isArray(traits)) throw new BadRequest("traits must be a list");
  return traits.flatMap((trait) => {
    if (!isObject(trait) || typeof trait.trait_key !== "string") {
      throw new BadRequest("each trait needs a trait_key");
    }
    const value = trait.trait_value ?? null;
    if (!allowTrait(ctx, trait.trait_key, value)) return [];
    const clean: Json = { trait_key: trait.trait_key, trait_value: value };
    if (typeof trait.transient === "boolean") clean.transient = trait.transient;
    return [clean];
  });
}

/** POST /identities/ body. It is rebuilt from known fields only. */
export function sanitizeIdentity(ctx: Context, body: unknown): Json {
  if (!isObject(body)) throw new BadRequest("body must be an object");
  const clean: Json = {};
  // Flagsmith allows a blank identifier for a random transient identity.
  if (body.identifier !== undefined && body.identifier !== null && body.identifier !== "") {
    clean.identifier = pseudonymiseIdentifier(ctx, body.identifier);
  }
  if (typeof body.transient === "boolean") clean.transient = body.transient;
  if (body.traits !== undefined && body.traits !== null) clean.traits = sanitizeTraitList(ctx, body.traits);
  return clean;
}

/** One trait write, as sent to /traits/ and /traits/bulk/. Null if refused. */
export function sanitizeTraitWrite(ctx: Context, body: unknown): Json | null {
  if (!isObject(body) || !isObject(body.identity) || typeof body.trait_key !== "string") {
    throw new BadRequest("a trait needs identity.identifier and trait_key");
  }
  const identifier = pseudonymiseIdentifier(ctx, body.identity.identifier);
  const value = body.trait_value ?? null;
  if (!allowTrait(ctx, body.trait_key, value)) return null;
  return { identity: { identifier }, trait_key: body.trait_key, trait_value: value };
}

function sanitizeEventTraits(ctx: Context, traits: unknown): Json | null {
  if (!isObject(traits)) return null;
  const kept = Object.entries(traits).filter(([key, value]) => allowTrait(ctx, key, value));
  return kept.length ? Object.fromEntries(kept) : null;
}

function metadataAllowed(ctx: Context, key: string, value: unknown): boolean {
  if (key === "sdk_version") return typeof value === "string" && SDK_VERSION.test(value);
  const scalar =
    typeof value === "number" ||
    typeof value === "boolean" ||
    (typeof value === "string" && VARIANT_KEY.test(value));
  // The SDK sets experiment_id itself; Flagsmith's own ids are short integers.
  if (key === "experiment_id") return scalar && SHORT_NUMBER.test(String(value));
  return ctx.policy.metadata.has(key) && scalar && !detectPii(value);
}

function sanitizeMetadata(ctx: Context, metadata: unknown): Json | null {
  if (!isObject(metadata)) return null;
  const kept = Object.entries(metadata).filter(([key, value]) => {
    const ok = metadataAllowed(ctx, key, value);
    if (!ok) ctx.stats.add("removed", `metadata:${key}`);
    return ok;
  });
  return kept.length ? Object.fromEntries(kept) : null;
}

/** Returns the value to forward, or undefined when it must be removed. */
function sanitizeValue(ctx: Context, event: string, value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (event === EXPOSURE_EVENT) {
    return typeof value === "string" && VARIANT_KEY.test(value) && !detectPii(value) ? value : undefined;
  }
  const rule = ctx.policy.events.get(event)!.value;
  if (rule === "none") return undefined;
  // SDKs send values as strings.
  if (rule === "number") {
    const text = typeof value === "string" || typeof value === "number" ? String(value) : "";
    return SHORT_NUMBER.test(text) ? value : undefined;
  }
  return matches(value, rule) && !detectPii(value) ? value : undefined;
}

function sanitizeEvent(ctx: Context, event: unknown): Json | null {
  if (!isObject(event) || typeof event.event !== "string") {
    ctx.stats.add("blocked", "malformed event");
    return null;
  }
  const name = event.event;
  if (name !== EXPOSURE_EVENT && !ctx.policy.events.has(name)) {
    ctx.stats.add("blocked", `event:${name}`);
    return null;
  }
  const featureName =
    typeof event.feature_name === "string" && FEATURE_NAME.test(event.feature_name)
      ? event.feature_name
      : null;
  const identifier =
    typeof event.identifier === "string" && event.identifier !== ""
      ? ctx.pseudonymise(event.identifier)
      : null;
  const value = sanitizeValue(ctx, name, event.value);
  if (value === undefined) ctx.stats.add("removed", `value:${name}`);

  // Rebuilt from known fields, so anything new an SDK adds is dropped.
  const clean: Json = {
    event: name,
    feature_name: featureName,
    identifier,
    value: value ?? null,
    traits: sanitizeEventTraits(ctx, event.traits),
    metadata: sanitizeMetadata(ctx, event.metadata),
    timestamp: Number.isSafeInteger(event.timestamp) ? event.timestamp : null,
  };
  for (const key of Object.keys(event)) {
    if (!(key in clean)) ctx.stats.add("removed", `field:${key}`);
  }
  ctx.stats.add("passed", `event:${name}`);
  return clean;
}

export function sanitizeEventBatch(ctx: Context, body: unknown): Json[] {
  if (!isObject(body) || !Array.isArray(body.events) || body.events.length === 0) {
    throw new BadRequest("events must be a non-empty list");
  }
  return body.events.flatMap<Json>((event) => sanitizeEvent(ctx, event) ?? []);
}

/**
 * Flagsmith echoes the identifier back and the SDK adopts it. Restore the raw
 * one so the app (and the next request's pseudonym) is unaffected.
 */
export function restoreIdentifier(body: unknown, rawIdentifier: string | null): unknown {
  if (!isObject(body) || !("identifier" in body)) return body;
  if (rawIdentifier === null) {
    const { identifier: _generated, ...rest } = body;
    return rest;
  }
  return { ...body, identifier: rawIdentifier };
}
