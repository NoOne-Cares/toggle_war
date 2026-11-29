// Copied from predent-flagsmith/tenant-kit/express/src/index.ts. Change it there
// first, then copy it here.
// Tenant-aware Flagsmith flags for multi-tenant Express apps. The organisation,
// not the user, is the Flagsmith identity, so everyone in a clinic, company or
// workspace sees the same thing and no user data is sent.
import { Flagsmith, type Flags } from "@flagsmith/nodejs";
import type { Request, RequestHandler } from "express";

export type TraitValue = string | number | boolean;

export interface Tenant {
  /** Your organisation ID. */
  id: string;
  /** What segments can target, e.g. { plan: "pro" }. */
  traits?: Record<string, TraitValue>;
}

export interface TenantFlagsOptions {
  /** Server-side environment key. Without it every check returns its fallback. */
  environmentKey?: string;
  /** Flagsmith (or gateway) API URL ending in /api/v1/ */
  apiUrl?: string;
  /** Reads the tenant from an authenticated request. Null means no tenant. */
  resolveTenant: (req: Request) => Tenant | null | Promise<Tenant | null>;
  /**
   * Evaluate in process using the environment document. Percentage splits then
   * hash the identifier you pass here, so don't combine it with a gateway that
   * pseudonymises identifiers for your browser SDK.
   */
  localEvaluation?: boolean;
  /** How long one tenant's flags are reused. Default 30 seconds. */
  cacheSeconds?: number;
  /** How long a request may wait for Flagsmith. Default 2000 ms. */
  timeoutMs?: number;
  onError?: (error: unknown) => void;
}

export interface TenantFlagSet {
  /** Whether the flag is on. The fallback covers a missing flag or an outage. */
  enabled(name: string, fallback?: boolean): boolean;
  value<T extends TraitValue>(name: string, fallback: T): T | TraitValue;
  /** Where the answers come from. */
  source: "flagsmith" | "fallback";
}

export const FLAG_OFF_CODE = "FEATURE_FLAG_OFF";
const FAILURE_CACHE_MS = 5000;
const MAX_CACHED_TENANTS = 5000;

export const identifierFor = (tenantId: string) => `org:${tenantId}`;

const fallbackSet: TenantFlagSet = {
  enabled: (_name, fallback = false) => fallback,
  value: (_name, fallback) => fallback,
  source: "fallback",
};

function flagSet(flags: Flags): TenantFlagSet {
  const find = (name: string) => {
    const flag = flags.getFlag(name);
    // isDefault marks a flag Flagsmith doesn't have.
    return flag.isDefault ? undefined : flag;
  };
  return {
    enabled: (name, fallback = false) => find(name)?.enabled ?? fallback,
    value: (name, fallback) => {
      const flag = find(name);
      return flag?.enabled && flag.value !== null && flag.value !== undefined
        ? (flag.value as TraitValue)
        : fallback;
    },
    source: "flagsmith",
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Flagsmith timed out")), ms);
    promise.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

export function createTenantFlags(options: TenantFlagsOptions) {
  const timeoutMs = options.timeoutMs ?? 2000;
  const cacheMs = (options.cacheSeconds ?? 30) * 1000;
  const onError = options.onError ?? (() => {});
  const client = options.environmentKey
    ? new Flagsmith({
        environmentKey: options.environmentKey,
        apiUrl: options.apiUrl,
        enableLocalEvaluation: options.localEvaluation ?? false,
        requestTimeoutSeconds: timeoutMs / 1000,
        retries: 1,
      })
    : null;

  const cache = new Map<string, { expires: number; flags: Promise<TenantFlagSet> }>();

  function forTenant(tenant: Tenant): Promise<TenantFlagSet> {
    if (!client) return Promise.resolve(fallbackSet);
    // A changed trait (such as an upgraded plan) gets its own entry.
    const key = JSON.stringify([tenant.id, tenant.traits ?? {}]);
    const cached = cache.get(key);
    if (cached && cached.expires > Date.now()) return cached.flags;

    const entry = { expires: Date.now() + cacheMs, flags: Promise.resolve(fallbackSet) };
    entry.flags = withTimeout(client.getIdentityFlags(identifierFor(tenant.id), tenant.traits), timeoutMs)
      .then(flagSet)
      .catch((error: unknown) => {
        onError(error);
        // Retry soon, without making every request wait for an outage.
        entry.expires = Date.now() + Math.min(FAILURE_CACHE_MS, cacheMs);
        return fallbackSet;
      });
    if (cache.size >= MAX_CACHED_TENANTS) cache.delete(cache.keys().next().value!);
    cache.set(key, entry);
    return entry.flags;
  }

  async function forRequest(req: Request): Promise<TenantFlagSet> {
    try {
      const tenant = await options.resolveTenant(req);
      return tenant ? await forTenant(tenant) : fallbackSet;
    } catch (error) {
      onError(error);
      return fallbackSet;
    }
  }

  function gate(
    name: string,
    blocked: (flags: TenantFlagSet) => boolean,
  ): RequestHandler {
    return (req, res, next) => {
      forRequest(req)
        .then((flags) => {
          if (!blocked(flags)) return next();
          res.status(403).json({
            error: "This feature isn't available for your organization.",
            details: { code: FLAG_OFF_CODE, flag: name },
          });
        })
        .catch(next);
    };
  }

  return {
    forTenant,
    forRequest,
    /** Allows the request only while the flag is on for this tenant. */
    requireFlag: (name: string, { fallback = false }: { fallback?: boolean } = {}) =>
      gate(name, (flags) => !flags.enabled(name, fallback)),
    /**
     * A kill switch: turning the flag ON blocks the feature. It can only take
     * access away, and an outage or a missing flag blocks nothing.
     */
    killSwitch: (name: string) => gate(name, (flags) => flags.enabled(name, false)),
    close: async () => {
      cache.clear();
      await client?.close();
    },
  };
}

export type TenantFlags = ReturnType<typeof createTenantFlags>;
