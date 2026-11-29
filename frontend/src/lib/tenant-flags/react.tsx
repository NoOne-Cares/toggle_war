// Copied from predent-flagsmith/tenant-kit/react/src/index.tsx. Change it there
// first, then copy it here.
/* eslint-disable react-refresh/only-export-components */
// Tenant-aware Flagsmith flags for React. The organisation is the Flagsmith
// identity, matching @predent-flagsmith/express on the server.
//
// Hiding something in the browser is not access control: gate the API too.
import { createFlagsmithInstance } from "@flagsmith/flagsmith";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type TraitValue = string | number | boolean;

export interface TenantFlagsProviderProps {
  /** Your organisation ID. Until it is known, every flag is off. */
  tenantId: string | null | undefined;
  /** What segments can target, e.g. { plan: "pro" }. */
  traits?: Record<string, TraitValue>;
  /** Client-side environment key. */
  environmentKey: string | null | undefined;
  /** Flagsmith (or gateway) API URL ending in /api/v1/ */
  apiUrl?: string;
  children: ReactNode;
}

type Enabled = ReadonlySet<string> | null;

// Null while loading, or when there is no provider.
const TenantFlagsContext = createContext<Enabled>(null);

export const identifierFor = (tenantId: string) => `org:${tenantId}`;

/**
 * Loads one tenant's flags. Children render immediately and are never remounted
 * when the flags arrive.
 */
export function TenantFlagsProvider({
  tenantId,
  traits,
  environmentKey,
  apiUrl,
  children,
}: TenantFlagsProviderProps) {
  // Flags are kept with the tenant they belong to, so a switch of tenant never
  // shows the previous one's features.
  const [loaded, setLoaded] = useState<{ key: string; enabled: ReadonlySet<string> } | null>(null);
  const traitsJson = JSON.stringify(traits ?? {});
  const key = JSON.stringify([tenantId, environmentKey, apiUrl, traitsJson]);

  useEffect(() => {
    if (!tenantId || !environmentKey) return;
    let active = true;
    const client = createFlagsmithInstance();
    const publish = () => {
      if (!active) return;
      const on = Object.entries(client.getAllFlags()).flatMap(([name, flag]) =>
        flag.enabled ? [name] : [],
      );
      setLoaded({ key, enabled: new Set(on) });
    };
    client
      .init({
        environmentID: environmentKey,
        ...(apiUrl && { api: apiUrl }),
        identity: identifierFor(tenantId),
        traits: JSON.parse(traitsJson) as Record<string, TraitValue>,
        onChange: publish,
      })
      .then(publish)
      .catch(() => {
        /* unreachable: every flag stays off */
      });
    return () => {
      active = false;
      client.stopListening?.();
    };
  }, [key, tenantId, environmentKey, apiUrl, traitsJson]);

  return (
    <TenantFlagsContext.Provider value={loaded?.key === key ? loaded.enabled : null}>
      {children}
    </TenantFlagsContext.Provider>
  );
}

/** Whether a flag is on for the current tenant. The fallback applies until flags load. */
export function useTenantFlag(name: string, fallback = false): boolean {
  const enabled = useContext(TenantFlagsContext);
  return enabled ? enabled.has(name) : fallback;
}

/** Renders its children only while the flag is on for the current tenant. */
export function Flagged({
  name,
  fallback = null,
  children,
}: {
  name: string;
  fallback?: ReactNode;
  children: ReactNode;
}) {
  return useTenantFlag(name) ? children : fallback;
}
