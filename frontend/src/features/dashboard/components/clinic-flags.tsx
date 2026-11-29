import { useEffect, useState, type ReactNode } from "react";

import { useOrganization } from "@/features/organization/hooks/use-organization";
import { useEntitlements } from "@/features/subscription/hooks/use-subscription";
import { loadFlagsmithConfig, type FlagsmithConfig } from "@/lib/flagsmith-config";
import { TenantFlagsProvider } from "@/lib/tenant-flags/react";

/** Flagsmith flags for the signed-in clinic: its ID and plan, nothing about the user. */
export function ClinicFlags({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<FlagsmithConfig | null>(null);
  const organizationId = useOrganization().data?.id;
  const entitlements = useEntitlements().data;

  useEffect(() => {
    let active = true;
    void loadFlagsmithConfig().then((value) => active && setConfig(value));
    return () => {
      active = false;
    };
  }, []);

  return (
    <TenantFlagsProvider
      // Wait for the plan, so the clinic is never recorded with the wrong one.
      tenantId={entitlements ? organizationId : null}
      traits={{ plan: entitlements?.planCode ?? "free" }}
      environmentKey={config?.environmentKey}
      apiUrl={config ? `${config.gatewayUrl.replace(/\/$/, "")}/api/v1/` : undefined}
    >
      {children}
    </TenantFlagsProvider>
  );
}
