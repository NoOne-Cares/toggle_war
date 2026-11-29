import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Clock, Lock, ShieldAlert, Sparkles } from "lucide-react";

import { isOrgAdmin } from "@/features/auth/lib/session";
import { useEntitlements } from "@/features/subscription/hooks/use-subscription";
import {
  ACCESS_COPY,
  BILLING_PATH,
  FEATURE_TIER,
  PLAN_NAMES,
  daysUntil,
  formatDate,
  type FeatureFlag,
} from "@/features/subscription/lib/plans";
import { useAppSelector } from "@/store/hooks";
import { Button } from "@/components/ui/button";
import { ActivityIndicator } from "@/components/ui/activity-indicator";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { cn } from "@/utils/cn";

function useIsOrgAdmin() {
  return isOrgAdmin(useAppSelector((s) => s.auth.user));
}

/** Days left in the trial at which the banner starts showing. */
const TRIAL_WARNING_DAYS = 7;

/**
 * A strip above every dashboard page while something needs attention: the
 * trial ending soon, a payment overdue, or the account read only. Locked and
 * suspended get the full-page SubscriptionLock instead.
 */
export function SubscriptionBanner() {
  const { data } = useEntitlements();
  const admin = useIsOrgAdmin();
  if (!data) return null;

  let tone: "warning" | "info";
  let title: string;
  let body: string;

  if (data.accessState === "grace" || data.accessState === "read_only") {
    const copy = ACCESS_COPY[data.accessState];
    tone = "warning";
    title = copy.title;
    const next =
      data.accessState === "grace"
        ? `Changes pause on ${formatDate(data.readOnlyAt)}.`
        : `The account locks on ${formatDate(data.lockedAt)}.`;
    body = `${admin ? copy.admin : copy.staff} ${next}`;
  } else if (
    data.accessState === "full" &&
    data.isTrial &&
    daysUntil(data.trialEndsAt) <= TRIAL_WARNING_DAYS
  ) {
    const days = daysUntil(data.trialEndsAt);
    tone = "info";
    title = days <= 1 ? "Your free trial ends today" : `Your free trial ends in ${days} days`;
    body = admin
      ? `Choose a plan before ${formatDate(data.trialEndsAt)} to keep your clinic's data.`
      : "Ask your clinic owner to choose a plan to keep using Predent.";
  } else {
    return null;
  }

  return (
    <div
      role="status"
      className={cn(
        "mb-(--page-gap) flex flex-col gap-3 rounded-lg px-4 py-3 sm:flex-row sm:items-center",
        tone === "warning" ? "bg-warning/12" : "bg-primary/10",
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        {tone === "warning" ? (
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning-darker dark:text-warning" strokeWidth={1.9} />
        ) : (
          <Clock className="mt-0.5 size-4 shrink-0 text-primary" strokeWidth={1.9} />
        )}
        <div className="min-w-0">
          <p className="text-sm font-semibold text-contrast-higher">{title}</p>
          <p className="text-xs text-contrast-medium">{body}</p>
        </div>
      </div>
      {admin && (
        <Button asChild size="sm" className="max-sm:w-full">
          <Link to={BILLING_PATH}>{data.isTrial ? "Choose a plan" : "Pay now"}</Link>
        </Button>
      )}
    </div>
  );
}

/** Full-page stop for a locked or suspended org, in place of the page content. */
export function SubscriptionLock() {
  const { data } = useEntitlements();
  const admin = useIsOrgAdmin();
  if (!data || (data.accessState !== "locked" && data.accessState !== "suspended")) return null;

  const copy = ACCESS_COPY[data.accessState];
  const locked = data.accessState === "locked";

  return (
    <div className="group-panel flex flex-1 items-center justify-center dark:bg-bg-light">
      <Empty className="py-16">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Lock strokeWidth={1.6} />
          </EmptyMedia>
          <EmptyTitle>{data.isTrial && locked ? "Your free trial has ended" : copy.title}</EmptyTitle>
          <EmptyDescription>
            {admin ? copy.admin : copy.staff}
            {locked && data.purgeAt && (
              <>
                {" "}
                Your clinic&apos;s records are permanently deleted on{" "}
                <strong className="font-semibold text-contrast-higher">{formatDate(data.purgeAt)}</strong>.
              </>
            )}
          </EmptyDescription>
        </EmptyHeader>
        {admin && locked && (
          <EmptyContent>
            <Button asChild>
              <Link to={BILLING_PATH}>Choose a plan</Link>
            </Button>
          </EmptyContent>
        )}
      </Empty>
    </div>
  );
}

/**
 * Renders `children` only when the plan includes `feature`; otherwise explains
 * which plan does. The server refuses the data either way (403
 * FEATURE_NOT_IN_PLAN) — this keeps the page from loading into an error.
 */
export function FeatureGate({ feature, children }: { feature: FeatureFlag; children: ReactNode }) {
  const { data, isLoading } = useEntitlements();
  const admin = useIsOrgAdmin();

  if (isLoading) {
    return (
      <div className="grid flex-1 place-items-center" aria-busy="true">
        <ActivityIndicator className="size-6" label="Checking your plan" />
      </div>
    );
  }
  // If entitlements couldn't load, let the page try: the server still decides.
  if (!data || data.features.includes(feature)) return <>{children}</>;

  const tier = FEATURE_TIER[feature];
  return (
    <div className="group-panel flex flex-1 items-center justify-center dark:bg-bg-light">
      <Empty className="py-16">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Sparkles strokeWidth={1.6} />
          </EmptyMedia>
          <EmptyTitle>{tier.label} is on {PLAN_NAMES[tier.plan]}</EmptyTitle>
          <EmptyDescription>
            {admin
              ? `You're on ${data.planName ?? "the free trial"}. Upgrade to ${PLAN_NAMES[tier.plan]} to unlock it for your whole team.`
              : `Ask your clinic owner to upgrade to ${PLAN_NAMES[tier.plan]} to use it.`}
          </EmptyDescription>
        </EmptyHeader>
        {admin && (
          <EmptyContent>
            <Button asChild>
              <Link to={BILLING_PATH}>Compare plans</Link>
            </Button>
          </EmptyContent>
        )}
      </Empty>
    </div>
  );
}

/** Small "Pro+" tag for a nav item the plan doesn't include. */
export function PlanTag({ feature, className }: { feature: FeatureFlag; className?: string }) {
  const { data } = useEntitlements();
  if (!data || data.features.includes(feature)) return null;
  return (
    <span
      className={cn(
        "ml-auto rounded-md bg-primary/12 px-1.5 text-2xs font-medium text-primary-dark dark:text-primary",
        className,
      )}
    >
      {PLAN_NAMES[FEATURE_TIER[feature].plan]}
    </span>
  );
}
