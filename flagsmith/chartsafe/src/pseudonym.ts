import { createHmac } from "node:crypto";

export const PSEUDONYM_PREFIX = "cs_";
export const MIN_KEY_LENGTH = 32;

export type Pseudonymise = (identifier: string) => string;

/**
 * Keyed, deterministic pseudonyms. The same identifier always maps to the same
 * value, so Flagsmith keeps bucketing consistently and joins exposures to
 * conversions. Changing the key re-buckets every user.
 */
export function createPseudonymiser(key: string): Pseudonymise {
  if (key.length < MIN_KEY_LENGTH) {
    throw new Error(`CHARTSAFE_KEY must be at least ${MIN_KEY_LENGTH} characters`);
  }
  return (identifier) =>
    PSEUDONYM_PREFIX + createHmac("sha256", key).update(identifier, "utf8").digest("hex").slice(0, 40);
}
