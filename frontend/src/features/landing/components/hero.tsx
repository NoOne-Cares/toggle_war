import { motion } from "framer-motion";
import { CheckIcon } from "@phosphor-icons/react";

import { CtaLink } from "@/features/landing/components/cta-link";
import { QueueCard } from "@/features/landing/components/mockups/queue-card";
import { ToothChartCard } from "@/features/landing/components/mockups/tooth-chart-card";
import { BalanceCard } from "@/features/landing/components/mockups/balance-card";
import { EASE, HERO, SIGNUP_PATH } from "@/features/landing/lib/content";

const enter = (delay: number) => ({
  initial: { opacity: 0, y: 64, filter: "blur(12px)" },
  animate: { opacity: 1, y: 0, filter: "blur(0px)" },
  transition: { duration: 1, ease: EASE, delay },
});

export function Hero() {
  return (
    <section aria-labelledby="hero-heading" className="px-4 pt-16 pb-16 md:px-8 md:pt-24">
      <div className="mx-auto flex max-w-[680px] flex-col items-center text-center">
        <motion.p
          {...enter(0)}
          className="rounded-full border border-(--lp-border) px-3 py-1 text-sm text-(--lp-muted)"
        >
          {HERO.eyebrow}
        </motion.p>
        <motion.h1
          {...enter(0.08)}
          id="hero-heading"
          className="lp-hero-heading mt-6 text-5xl font-semibold tracking-tight md:text-6xl"
        >
          {HERO.headline[0]}
          <br />
          {HERO.headline[1]}
        </motion.h1>
        <motion.p {...enter(0.16)} className="mt-6 text-lg text-(--lp-muted)">
          {HERO.subheadline}
        </motion.p>
        <motion.div {...enter(0.24)} className="mt-8 flex flex-col items-center gap-4">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <CtaLink to={SIGNUP_PATH}>{HERO.cta}</CtaLink>
            <CtaLink to="/demo" variant="ghost">
              Try the demo
            </CtaLink>
          </div>
          <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm text-(--lp-muted)">
            {HERO.proof.map((item) => (
              <li key={item} className="flex items-center gap-1">
                <CheckIcon aria-hidden weight="bold" className="size-4 text-(--lp-accent)" />
                {item}
              </li>
            ))}
          </ul>
        </motion.div>
      </div>

      <motion.div
        {...enter(0.4)}
        className="mx-auto mt-16 grid max-w-6xl items-start gap-4 md:grid-cols-12 md:gap-6"
      >
        <ToothChartCard className="hidden md:col-span-4 md:mt-16 md:block" />
        <QueueCard className="md:col-span-5" />
        <BalanceCard className="md:col-span-3 md:mt-24" />
      </motion.div>
      <p className="mt-6 text-center text-xs text-(--lp-muted)">
        Screens shown with sample data.
      </p>
    </section>
  );
}
