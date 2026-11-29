import { useState } from "react";
import { Check } from "lucide-react";
import { toast } from "sonner";

import { parseApiError } from "@/features/appointments/lib/api-error";
import { SettingsGroup, SettingsRow, Section } from "@/features/dashboard/components/page";
import {
  subscriptionApi,
  type CatalogPlan,
  type PlanCode,
  type SubscriptionOverview,
} from "@/features/subscription/api/subscription-api";
import {
  useCancelSubscription,
  useChangePlan,
  useOrgPriceCatalog,
  useRefreshSubscription,
  useSubscriptionOverview,
} from "@/features/subscription/hooks/use-subscription";
import {
  PLAN_COPY,
  PLAN_NAMES,
  formatCount,
  formatDate,
  formatPrice,
  formatStorage,
} from "@/features/subscription/lib/plans";
import { openSubscriptionCheckout } from "@/features/subscription/lib/razorpay-checkout";
import { ActivityIndicator } from "@/components/ui/activity-indicator";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/utils/cn";

const STATE_BADGE: Record<
  SubscriptionOverview["accessState"],
  { label: string; variant: "success" | "warning" | "destructive" }
> = {
  full: { label: "Active", variant: "success" },
  grace: { label: "Payment overdue", variant: "warning" },
  read_only: { label: "Read only", variant: "warning" },
  locked: { label: "Locked", variant: "destructive" },
  suspended: { label: "Suspended", variant: "destructive" },
};

function percent(used: number, limit: number | null) {
  if (!limit) return 0;
  return Math.min(100, Math.round((used / limit) * 100));
}

/**
 * Pays through Razorpay Checkout, then waits for the webhook: the plan changes
 * on the server once the payment is confirmed, not when this window closes.
 */
function usePay() {
  const refresh = useRefreshSubscription();
  const [pending, setPending] = useState<string | null>(null);

  const pay = async (key: string, start: () => ReturnType<typeof subscriptionApi.checkout>, label: string) => {
    setPending(key);
    try {
      const session = await start();
      if (!session.razorpayKeyId) throw new Error("Online payments aren't set up yet. Contact Predent support.");
      const result = await openSubscriptionCheckout({
        keyId: session.razorpayKeyId,
        subscriptionId: session.razorpaySubscriptionId,
        description: label,
      });
      if (result === "paid") {
        toast.success("Payment received", {
          description: "Your plan updates as soon as Razorpay confirms it, usually within a minute.",
        });
        // The webhook usually lands within seconds.
        for (const delay of [3000, 10000, 30000]) setTimeout(() => void refresh(), delay);
      }
    } catch (error) {
      toast.error(
        error instanceof Error && !("isAxiosError" in error)
          ? error.message
          : parseApiError(error, "Couldn't start the payment. Please try again.").message,
      );
    } finally {
      setPending(null);
    }
  };

  return { pay, pending };
}

function UsageRows({ overview }: { overview: SubscriptionOverview }) {
  const { storage, messages } = overview.usage;
  const storageLimit = storage.limitBytes ? Number(storage.limitBytes) : null;
  const rows = [
    {
      label: "Storage",
      detail: `${formatStorage(storage.usedBytes)} of ${formatStorage(storage.limitBytes)}`,
      value: percent(Number(storage.usedBytes), storageLimit),
    },
    {
      label: "WhatsApp this month",
      detail: `${messages.whatsapp.used} of ${messages.whatsapp.allowance}${messages.whatsapp.credits ? `, plus ${messages.whatsapp.credits} prepaid` : ""}`,
      value: percent(messages.whatsapp.used, messages.whatsapp.allowance),
    },
    {
      label: "SMS this month",
      detail: `${messages.sms.used} of ${messages.sms.allowance}${messages.sms.credits ? `, plus ${messages.sms.credits} prepaid` : ""}`,
      value: percent(messages.sms.used, messages.sms.allowance),
    },
  ];

  return (
    <SettingsGroup>
      {rows.map((row) => (
        <SettingsRow key={row.label} label={row.label} description={row.detail}>
          <Progress
            value={row.value}
            aria-label={`${row.label}: ${row.value}% used`}
            className="w-40 max-sm:w-full"
            indicatorColor={row.value >= 90 ? "bg-warning" : undefined}
          />
        </SettingsRow>
      ))}
    </SettingsGroup>
  );
}

function PlanCard({
  plan,
  currency,
  current,
  action,
}: {
  plan: CatalogPlan;
  currency: string;
  current: boolean;
  action: React.ReactNode;
}) {
  const copy = PLAN_COPY[plan.code];
  const price = plan.prices.find((p) => p.interval === "monthly");
  const featured = plan.code === "pro_plus";

  return (
    <li
      className={cn(
        "group-panel flex flex-col gap-4 p-5 dark:bg-bg-light",
        featured && "shadow-[0_0_0_0.125rem_var(--color-primary)]",
      )}
    >
      <div className="flex items-center gap-2">
        <h3 className="text-base font-semibold text-contrast-higher">{PLAN_NAMES[plan.code]}</h3>
        {current && <Badge variant="secondary">Current</Badge>}
        {featured && !current && <Badge>Most complete</Badge>}
      </div>
      <p className="text-sm text-contrast-medium">{copy.tagline}</p>
      <p className="flex items-baseline gap-1">
        <span className="text-2xl font-semibold tracking-tight text-contrast-higher tabular-nums">
          {price ? formatPrice(price.amount, currency) : formatPrice(0, currency)}
        </span>
        <span className="text-sm text-contrast-medium">
          {price ? "a month" : `for ${plan.trialDays ?? 30} days`}
        </span>
      </p>
      <p className="text-xs text-contrast-medium">
        {formatStorage(plan.storageLimitBytes)} storage · {formatCount(plan.whatsappMessagesPerMonth)} WhatsApp and{" "}
        {formatCount(plan.smsMessagesPerMonth)} SMS a month
      </p>
      <ul className="flex flex-1 flex-col gap-2 text-sm">
        {copy.intro && <li className="text-contrast-medium">{copy.intro}</li>}
        {copy.lines.map((line) => (
          <li key={line.text} className="flex gap-2 text-contrast-higher">
            <Check className="mt-0.5 size-4 shrink-0 text-primary" strokeWidth={2.2} />
            <span>
              {line.text}
              {line.soon && (
                <Badge variant="secondary" className="ml-1.5 align-middle">
                  Soon
                </Badge>
              )}
            </span>
          </li>
        ))}
      </ul>
      {action}
    </li>
  );
}

// Plan, usage and payment for the clinic, at /me/billing. Org Admins only.
// Reachable even when the account is locked: it's how the clinic pays.
export default function BillingPage() {
  const overview = useSubscriptionOverview();
  const catalog = useOrgPriceCatalog();
  const changePlan = useChangePlan();
  const cancel = useCancelSubscription();
  const { pay, pending } = usePay();

  if (overview.isLoading || catalog.isLoading) {
    return (
      <div className="group-panel flex min-h-72 flex-col items-center justify-center gap-2 dark:bg-bg-light" aria-busy="true">
        <ActivityIndicator className="size-6" label="Loading your plan" />
        <p className="text-sm text-contrast-medium">Loading your plan…</p>
      </div>
    );
  }

  if (overview.isError || catalog.isError || !overview.data || !catalog.data) {
    return (
      <div role="alert" className="group-panel flex min-h-72 flex-col items-center justify-center gap-2 p-6 text-center dark:bg-bg-light">
        <p className="text-sm font-semibold text-contrast-higher">Couldn&apos;t load your plan</p>
        <p className="text-sm text-contrast-medium">Check your connection and try again.</p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            void overview.refetch();
            void catalog.refetch();
          }}
        >
          Retry
        </Button>
      </div>
    );
  }

  const data = overview.data;
  const { currency } = catalog.data.region;
  const sub = data.subscription;
  const onRazorpay = sub?.managedBy === "razorpay" && (sub.status === "active" || sub.status === "past_due");
  const bySupport = sub?.managedBy === "support" && sub.status === "active";
  const currentCode: PlanCode | null = data.plan.code;
  const badge = STATE_BADGE[data.accessState];
  const storageAddon = catalog.data.addons.find((a) => a.kind === "storage");

  const statusLine = data.isTrial
    ? `Free trial until ${formatDate(data.trialEndsAt)}`
    : data.paidThrough
      ? `${data.cancelAtPeriodEnd ? "Ends" : "Renews"} on ${formatDate(data.paidThrough)}`
      : "Managed by Predent support";

  const actionFor = (plan: CatalogPlan) => {
    if (plan.code === "free") {
      return (
        <Button variant="outline" disabled>
          {data.isTrial ? "Current plan" : "Not available"}
        </Button>
      );
    }
    const isCurrent = !data.isTrial && currentCode === plan.code;
    if (isCurrent) return <Button variant="outline" disabled>Current plan</Button>;
    if (bySupport) return <Button variant="outline" disabled>Contact support to change</Button>;

    const target = plan.code;
    if (onRazorpay) {
      return (
        <Button
          variant={plan.code === "pro_plus" ? "default" : "outline"}
          disabled={changePlan.isPending}
          onClick={() =>
            changePlan.mutate(target, {
              onSuccess: (result) =>
                toast.success(`Switching to ${PLAN_NAMES[target]}`, {
                  description:
                    result.effective === "now"
                      ? "The upgrade applies as soon as the prorated payment is confirmed."
                      : `The change applies when your current period ends on ${formatDate(data.paidThrough)}.`,
                }),
              onError: (error) => toast.error(parseApiError(error, "Couldn't change your plan.").message),
            })
          }
        >
          {changePlan.isPending && changePlan.variables === target ? "Switching…" : `Switch to ${PLAN_NAMES[target]}`}
        </Button>
      );
    }
    return (
      <Button
        variant={plan.code === "pro_plus" ? "default" : "outline"}
        disabled={pending !== null}
        onClick={() => pay(target, () => subscriptionApi.checkout(target), `${PLAN_NAMES[target]} plan`)}
      >
        {pending === target ? "Opening payment…" : `Choose ${PLAN_NAMES[target]}`}
      </Button>
    );
  };

  return (
    <div className="flex flex-col gap-(--page-gap)">
      <Section title="Current plan">
        <SettingsGroup>
          <SettingsRow label={data.plan.name ?? "No plan"} description={statusLine}>
            <Badge variant={badge.variant}>{badge.label}</Badge>
          </SettingsRow>
          {data.purgeAt && data.accessState !== "full" && (
            <SettingsRow
              label="Data deletion date"
              description="If nothing is paid by then, every record and uploaded file is permanently deleted."
            >
              <span className="text-sm font-medium text-contrast-higher tabular-nums">{formatDate(data.purgeAt)}</span>
            </SettingsRow>
          )}
          {onRazorpay && !data.cancelAtPeriodEnd && (
            <SettingsRow label="Cancel subscription" description="You keep full access until the end of the paid period.">
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="outline" size="sm">Cancel</Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Cancel your subscription?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Nothing changes until {formatDate(data.paidThrough)}. After that the account becomes read only,
                      then locks, and the clinic&apos;s data is permanently deleted 37 days after that date.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Keep my plan</AlertDialogCancel>
                    <AlertDialogAction
                      onClick={() =>
                        cancel.mutate(undefined, {
                          onSuccess: () =>
                            toast.success("Subscription cancelled", {
                              description: `You have full access until ${formatDate(data.paidThrough)}.`,
                            }),
                          onError: (error) =>
                            toast.error(parseApiError(error, "Couldn't cancel the subscription.").message),
                        })
                      }
                    >
                      Cancel subscription
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </SettingsRow>
          )}
        </SettingsGroup>
      </Section>

      <Section title="Usage">
        <UsageRows overview={data} />
      </Section>

      <Section
        title="Plans"
        description={`Prices in ${currency} for ${catalog.data.region.name}. Taxes may apply.`}
      >
        <ul className="grid gap-4 md:grid-cols-3">
          {catalog.data.plans.map((plan) => (
            <PlanCard
              key={plan.code}
              plan={plan}
              currency={currency}
              current={plan.code === "free" ? data.isTrial : !data.isTrial && currentCode === plan.code}
              action={actionFor(plan)}
            />
          ))}
        </ul>
      </Section>

      {storageAddon && (
        <Section title="Add-ons" description="Billed monthly alongside your plan. Cancel any time.">
          <SettingsGroup>
            <SettingsRow
              label={storageAddon.name}
              description={`${formatPrice(storageAddon.price, currency)} a month for each ${formatStorage(storageAddon.unitAmount)}`}
            >
              <Button
                variant="outline"
                size="sm"
                disabled={data.isTrial || pending !== null}
                title={data.isTrial ? "Add-ons are available on Pro and Pro+" : undefined}
                onClick={() =>
                  pay("addon", () => subscriptionApi.buyAddon(storageAddon.code, 1), storageAddon.name)
                }
              >
                {pending === "addon" ? "Opening payment…" : data.isTrial ? "Pro and Pro+ only" : "Add 10 GB"}
              </Button>
            </SettingsRow>
          </SettingsGroup>
        </Section>
      )}
    </div>
  );
}
