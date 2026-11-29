// Flagsmith Experimentation, with the organization as the identity. Optional:
// without FLAGSMITH_SERVER_KEY nothing is evaluated or recorded.
import "@/config/env"; // loads .env
import { Flagsmith } from "@flagsmith/nodejs";
import { logger } from "@/lib/logger";
import { identifierFor } from "@/lib/tenant-flags/kit";

const apiUrl = process.env.FLAGSMITH_API_URL;
const environmentKey = process.env.FLAGSMITH_SERVER_KEY;

const client = environmentKey
  ? new Flagsmith({
      environmentKey,
      apiUrl,
      requestTimeoutSeconds: 5,
      retries: 1,
      enableEvents: true,
      // The events API sits beside the flags API: .../api/ rather than .../api/v1/
      ...(apiUrl && { eventProcessorConfig: { eventsApiUrl: apiUrl.replace(/v1\/?$/, "") } }),
    })
  : null;

const warn = (error: unknown) =>
  logger.warn(`Flagsmith experiment unavailable: ${error instanceof Error ? error.message : error}`);

/**
 * The organization's variant, recording its exposure. Null (show the default,
 * record nothing) when Flagsmith is off or unreachable, or the organization
 * isn't in a running experiment.
 */
async function assignVariant(
  feature: string,
  organizationId: string,
  traits: Record<string, string | boolean>,
): Promise<string | null> {
  if (!client) return null;
  try {
    const flag = await client.getExperimentFlag(feature, identifierFor(organizationId), traits);
    return flag.enabled && "experiment" in flag && flag.experiment?.inExperiment ? (flag.variant ?? null) : null;
  } catch (error) {
    warn(error);
    return null;
  }
}

function track(event: string, organizationId: string, value?: number) {
  try {
    client?.trackEvent(event, { identifier: identifierFor(organizationId), ...(value !== undefined && { value }) });
  } catch (error) {
    warn(error);
  }
}

export const experiments = { assignVariant, track, close: async () => client?.close(2000) };
