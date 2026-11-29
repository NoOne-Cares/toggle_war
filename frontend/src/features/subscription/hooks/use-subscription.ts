import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  subscriptionApi,
  type PlanCode,
} from "@/features/subscription/api/subscription-api";
import type { FeatureFlag } from "@/features/subscription/lib/plans";
import { hasSession } from "@/features/auth/lib/session";

export const ENTITLEMENTS_KEY = ["subscription", "entitlements"] as const;
export const OVERVIEW_KEY = ["subscription", "overview"] as const;

/** The org's plan, feature flags and access state. Shared by every page. */
export function useEntitlements() {
  return useQuery({
    queryKey: ENTITLEMENTS_KEY,
    queryFn: subscriptionApi.entitlements,
    enabled: hasSession(),
    staleTime: 60_000,
    // A deadline (trial end, overdue payment) can pass while the tab is open.
    refetchInterval: 5 * 60_000,
  });
}

/**
 * Whether the org's plan includes a flag. Undefined while loading, so callers
 * can wait rather than flash an upgrade prompt.
 */
export function useFeature(flag: FeatureFlag): boolean | undefined {
  const { data } = useEntitlements();
  return data ? data.features.includes(flag) : undefined;
}

export function useSubscriptionOverview() {
  return useQuery({ queryKey: OVERVIEW_KEY, queryFn: subscriptionApi.overview, staleTime: 30_000 });
}

export function useOrgPriceCatalog() {
  return useQuery({
    queryKey: ["subscription", "plans"],
    queryFn: subscriptionApi.plans,
    staleTime: 10 * 60_000,
  });
}

export function usePublicPricing(country: string | undefined) {
  return useQuery({
    queryKey: ["pricing", country ?? "default"],
    queryFn: () => subscriptionApi.publicPricing(country),
    staleTime: 60 * 60_000,
    retry: 1,
  });
}

/** Refreshes everything that depends on the plan, after a payment or plan change. */
export function useRefreshSubscription() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ["subscription"] });
}

export function useChangePlan() {
  const refresh = useRefreshSubscription();
  return useMutation({
    mutationFn: (planCode: Exclude<PlanCode, "free">) => subscriptionApi.changePlan(planCode),
    onSuccess: refresh,
  });
}

export function useCancelSubscription() {
  const refresh = useRefreshSubscription();
  return useMutation({ mutationFn: subscriptionApi.cancel, onSuccess: refresh });
}
