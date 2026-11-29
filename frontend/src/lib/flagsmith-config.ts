export interface FlagsmithConfig {
  /** ChartSafe's URL, e.g. http://localhost:8787 */
  gatewayUrl: string;
  /** The Flagsmith client-side environment key. Public by design. */
  environmentKey: string;
}

async function load(): Promise<FlagsmithConfig | null> {
  try {
    const response = await fetch("/flagsmith-config.json", { cache: "no-store" });
    if (response.ok) {
      const config = (await response.json()) as Partial<FlagsmithConfig>;
      if (config.gatewayUrl && config.environmentKey) return config as FlagsmithConfig;
    }
  } catch {
    /* no runtime config */
  }
  const gatewayUrl = import.meta.env.VITE_FLAGSMITH_GATEWAY_URL as string | undefined;
  const environmentKey = import.meta.env.VITE_FLAGSMITH_ENVIRONMENT_KEY as string | undefined;
  return gatewayUrl && environmentKey ? { gatewayUrl, environmentKey } : null;
}

let pending: Promise<FlagsmithConfig | null> | null = null;

/**
 * Read at runtime from /flagsmith-config.json, so a new gateway address doesn't
 * need a rebuild. Build-time variables are the fallback. Null means no flags.
 */
export function loadFlagsmithConfig(): Promise<FlagsmithConfig | null> {
  pending ??= load();
  return pending;
}
