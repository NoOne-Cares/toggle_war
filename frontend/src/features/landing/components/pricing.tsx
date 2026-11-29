import { useMemo } from "react";
import { CheckIcon, HardDrivesIcon } from "@phosphor-icons/react";

import { cn } from "@/utils/cn";
import { CtaLink } from "@/features/landing/components/cta-link";
import { Reveal } from "@/features/landing/components/reveal";
import { SectionHeading } from "@/features/landing/components/sections";
import { SIGNUP_PATH } from "@/features/landing/lib/content";
import type { CatalogPlan } from "@/features/subscription/api/subscription-api";
import { usePublicPricing } from "@/features/subscription/hooks/use-subscription";
import {
  FALLBACK_CATALOG,
  PLAN_COPY,
  PLAN_NAMES,
  formatCount,
  formatPrice,
  formatStorage,
  guessCountry,
} from "@/features/subscription/lib/plans";

const CTA_LABEL: Record<CatalogPlan["code"], string> = {
  free: "Start your free trial",
  pro: "Start with Pro",
  pro_plus: "Start with Pro+",
};

function PlanCard({ plan, currency, index }: { plan: CatalogPlan; currency: string; index: number }) {
  const copy = PLAN_COPY[plan.code];
  const featured = plan.code === "pro_plus";
  const monthly = plan.prices.find((p) => p.interval === "monthly");

  return (
    <Reveal
      as="li"
      delay={index * 0.08}
      className={cn(
        "flex flex-col rounded-2xl border p-6",
        featured
          ? "border-(--lp-accent) bg-(--lp-surface)"
          : "border-(--lp-border) bg-(--lp-card)",
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-lg font-semibold">{PLAN_NAMES[plan.code]}</h3>
        {featured && (
          <span className="rounded-full bg-(--lp-accent)/10 px-2 py-0.5 text-xs font-semibold text-(--lp-accent)">
            Most complete
          </span>
        )}
      </div>
      {/* Two lines tall on every card, so prices and buttons line up across the row. */}
      <p className="mt-1 text-sm text-(--lp-muted) md:min-h-10">{copy.tagline}</p>

      <p className="mt-4 flex items-baseline gap-2">
        <span className="text-3xl font-semibold tracking-tight tabular-nums">
          {formatPrice(monthly?.amount ?? 0, currency)}
        </span>
        <span className="text-sm text-(--lp-muted)">
          {monthly ? "a month" : `for ${plan.trialDays ?? 30} days`}
        </span>
      </p>
      <p className="mt-1 text-xs text-(--lp-muted)">
        {formatStorage(plan.storageLimitBytes)} storage, {formatCount(plan.whatsappMessagesPerMonth)} WhatsApp and{" "}
        {formatCount(plan.smsMessagesPerMonth)} SMS reminders a month
        <span className="ml-2 rounded-full border border-(--lp-border) px-2 py-0.5 text-xs font-semibold text-(--lp-muted)">
          Upcoming
        </span>
      </p>

      <CtaLink
        to={SIGNUP_PATH}
        size="header"
        variant={featured ? "solid" : "ghost"}
        className={cn("mt-4 justify-center", !featured && "border border-(--lp-border)")}
      >
        {CTA_LABEL[plan.code]}
      </CtaLink>

      <ul className="mt-6 flex flex-col gap-2">
        {copy.intro && <li className="text-xs font-semibold text-(--lp-muted)">{copy.intro}</li>}
        {copy.lines.map((line) => (
          <li key={line.text} className="flex gap-2 text-sm">
            <CheckIcon aria-hidden weight="bold" className="mt-0.5 size-4 shrink-0 text-(--lp-accent)" />
            <span>
              {line.text}
              {line.soon && (
                <span className="ml-2 rounded-full border border-(--lp-border) px-2 py-0.5 text-xs text-(--lp-muted)">
                  Soon
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </Reveal>
  );
}

/** Same footprint as a card, so nothing jumps when prices arrive. */
function PlanCardSkeleton() {
  return (
    <li aria-hidden className="flex flex-col gap-3 rounded-2xl border border-(--lp-border) p-6">
      <div className="h-6 w-16 animate-pulse rounded-lg bg-(--lp-surface)" />
      <div className="h-5 w-4/5 animate-pulse rounded-lg bg-(--lp-surface)" />
      <div className="mt-2 h-8 w-32 animate-pulse rounded-lg bg-(--lp-surface)" />
      <div className="h-8 w-full animate-pulse rounded-full bg-(--lp-surface)" />
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-4 w-full animate-pulse rounded-lg bg-(--lp-surface)" />
      ))}
    </li>
  );
}

export function Pricing() {
  // Only picks which prices to show; the price a clinic pays is set by the
  // country it registers in.
  const country = useMemo(() => guessCountry(), []);
  const pricing = usePublicPricing(country);
  const catalog = pricing.data ?? (pricing.isError ? FALLBACK_CATALOG : undefined);
  const storageAddon = catalog?.addons.find((a) => a.kind === "storage");

  return (
    <section id="pricing" aria-labelledby="pricing-heading" className="px-4 py-16 md:px-8 md:py-24">
      <div className="mx-auto max-w-6xl">
        <SectionHeading
          id="pricing-heading"
          eyebrow="Pricing"
          title="One monthly price for the whole clinic"
          lead="Try every feature free for 30 days, then pay one price for your clinic, not for each dentist."
        />

        <ul className="mx-auto mt-12 grid max-w-5xl gap-4 md:grid-cols-3" aria-busy={!catalog}>
          {catalog
            ? catalog.plans.map((plan, i) => (
                <PlanCard key={plan.code} plan={plan} currency={catalog.region.currency} index={i} />
              ))
            : [0, 1, 2].map((i) => <PlanCardSkeleton key={i} />)}
        </ul>

        {catalog && (
          <Reveal className="mt-8 flex flex-col items-center gap-3 text-center">
            {storageAddon && (
              <p className="flex items-center gap-2 text-sm">
                <HardDrivesIcon aria-hidden weight="duotone" className="size-5 shrink-0 text-(--lp-accent)" />
                Need more room? Add {formatStorage(storageAddon.unitAmount)} for{" "}
                {formatPrice(storageAddon.price, catalog.region.currency)} a month on any paid plan.
              </p>
            )}
            <p className="max-w-[680px] text-sm text-(--lp-muted)">
              Prices shown in {catalog.region.currency} for {catalog.region.name}. Your price is set by the country your
              clinic registers in, and stays the same for as long as you keep your plan. Taxes may apply.
            </p>
          </Reveal>
        )}
      </div>
    </section>
  );
}
