import { CheckIcon, XIcon } from "@phosphor-icons/react";

import { cn } from "@/utils/cn";
import { CtaLink } from "@/features/landing/components/cta-link";
import { Reveal } from "@/features/landing/components/reveal";
import {
  BENEFITS,
  FEATURES,
  FINAL_CTA,
  HERO,
  PROBLEM,
  SIGNUP_PATH,
  STEPS,
  ROLE_OUTCOMES,
} from "@/features/landing/lib/content";

const CONTAINER = "mx-auto max-w-6xl";
const SECTION = "px-4 py-16 md:px-8 md:py-24";

export function SectionHeading({
  id,
  eyebrow,
  title,
  lead,
}: {
  id: string;
  eyebrow: string;
  title: string;
  lead?: string;
}) {
  return (
    <Reveal className="mx-auto max-w-[680px] text-center">
      <p className="text-sm font-semibold text-(--lp-accent)">{eyebrow}</p>
      <h2 id={id} className="mt-3 text-3xl font-semibold tracking-tight md:text-4xl">
        {title}
      </h2>
      {lead && <p className="mt-4 text-lg text-(--lp-muted)">{lead}</p>}
    </Reveal>
  );
}

export function ProblemSolution() {
  return (
    <section aria-labelledby="problem-heading" className={SECTION}>
      <div className={CONTAINER}>
        <SectionHeading id="problem-heading" eyebrow="Why clinics switch" title={PROBLEM.title} />
        <div className="mt-12 grid gap-4 md:grid-cols-2 md:gap-6">
          <Reveal className="rounded-2xl border border-(--lp-border) p-6 md:p-8">
            <h3 className="text-lg font-semibold text-(--lp-muted)">Without Predent</h3>
            <ul className="mt-6 flex flex-col gap-4">
              {PROBLEM.before.map((line) => (
                <li key={line} className="flex gap-3 text-base text-(--lp-muted)">
                  <XIcon aria-hidden weight="bold" className="mt-1 size-4 shrink-0" />
                  {line}
                </li>
              ))}
            </ul>
          </Reveal>
          <Reveal delay={0.1} className="rounded-2xl border border-(--lp-border) bg-(--lp-surface) p-6 md:p-8">
            <h3 className="text-lg font-semibold">With Predent</h3>
            <ul className="mt-6 flex flex-col gap-4">
              {PROBLEM.after.map((line) => (
                <li key={line} className="flex gap-3 text-base">
                  <CheckIcon
                    aria-hidden
                    weight="bold"
                    className="mt-1 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                  />
                  {line}
                </li>
              ))}
            </ul>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

export function Benefits() {
  return (
    <section aria-labelledby="benefits-heading" className={SECTION}>
      <div className={CONTAINER}>
        <SectionHeading
          id="benefits-heading"
          eyebrow="What changes"
          title="Less chasing, more chair time"
          lead="The busywork that eats a receptionist's morning is handled by the system, not by a person with a pen."
        />
        <ul className="mt-12 grid gap-4 md:grid-cols-2 md:gap-6">
          {BENEFITS.map(({ icon: Icon, title, body }, i) => (
            <Reveal
              as="li"
              key={title}
              delay={(i % 2) * 0.08}
              className="rounded-2xl border border-(--lp-border) bg-(--lp-card) p-6 md:p-8"
            >
              <span className="grid size-12 place-items-center rounded-xl bg-(--lp-accent)/10">
                <Icon aria-hidden weight="duotone" className="size-6 text-(--lp-accent)" />
              </span>
              <h3 className="mt-6 text-xl font-semibold">{title}</h3>
              <p className="mt-2 text-base text-(--lp-muted)">{body}</p>
            </Reveal>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function HowItWorks() {
  return (
    <section id="how-it-works" aria-labelledby="how-heading" className={SECTION}>
      <div className={CONTAINER}>
        <SectionHeading
          id="how-heading"
          eyebrow="How it works"
          title="From signup to first booking in three steps"
        />
        <ol className="mt-12 grid gap-4 md:grid-cols-3 md:gap-6">
          {STEPS.map((step, i) => (
            <Reveal
              as="li"
              key={step.title}
              delay={i * 0.08}
              className="rounded-2xl border border-(--lp-border) p-6"
            >
              <span className="font-mono text-sm text-(--lp-accent) tabular-nums">
                Step {i + 1}
              </span>
              <h3 className="mt-3 text-xl font-semibold">{step.title}</h3>
              <p className="mt-2 text-base text-(--lp-muted)">{step.body}</p>
            </Reveal>
          ))}
        </ol>
      </div>
    </section>
  );
}

export function FeatureGrid() {
  return (
    <section id="features" aria-labelledby="features-heading" className={SECTION}>
      <div className={CONTAINER}>
        <SectionHeading
          id="features-heading"
          eyebrow="Features"
          title="Everything the front desk and the chair need"
        />
        <ul className="mt-12 grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, body }, i) => (
            <Reveal as="li" key={title} delay={(i % 3) * 0.06} className="flex gap-4">
              <Icon aria-hidden weight="duotone" className="mt-0.5 size-6 shrink-0 text-(--lp-accent)" />
              <div>
                <h3 className="text-base font-semibold">{title}</h3>
                <p className="mt-1 text-sm text-(--lp-muted)">{body}</p>
              </div>
            </Reveal>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function RoleOutcomes() {
  return (
    <section aria-labelledby="roles-heading" className={SECTION}>
      <div className={CONTAINER}>
        <SectionHeading
          id="roles-heading"
          eyebrow="For your team"
          title="What changes for each person"
        />
        <ul className="mt-12 grid gap-4 md:grid-cols-3 md:gap-6">
          {ROLE_OUTCOMES.map((outcome, i) => (
            <Reveal
              as="li"
              key={outcome.role}
              delay={i * 0.08}
              className="rounded-2xl border border-(--lp-border) bg-(--lp-card) p-6"
            >
              <span className="font-mono text-sm text-(--lp-accent)">{outcome.role}</span>
              <h3 className="mt-3 text-xl font-semibold">{outcome.title}</h3>
              <p className="mt-2 text-base text-(--lp-muted)">{outcome.body}</p>
            </Reveal>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function FinalCta() {
  return (
    <section aria-labelledby="final-cta-heading" className={SECTION}>
      <Reveal
        className={cn(
          CONTAINER,
          "flex flex-col items-center rounded-2xl border border-(--lp-border) bg-(--lp-surface) px-6 py-16 text-center md:py-24",
        )}
      >
        <h2
          id="final-cta-heading"
          className="max-w-[680px] text-4xl font-semibold tracking-tight md:text-5xl"
        >
          {FINAL_CTA.title[0]}
          <br />
          {FINAL_CTA.title[1]}
        </h2>
        <p className="mt-4 max-w-[680px] text-lg text-(--lp-muted)">{FINAL_CTA.body}</p>
        <CtaLink to={SIGNUP_PATH} className="mt-8">
          {HERO.cta}
        </CtaLink>
        <ul className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm text-(--lp-muted)">
          {FINAL_CTA.reassurance.map((item) => (
            <li key={item} className="flex items-center gap-1">
              <CheckIcon aria-hidden weight="bold" className="size-4 text-(--lp-accent)" />
              {item}
            </li>
          ))}
        </ul>
      </Reveal>
    </section>
  );
}
