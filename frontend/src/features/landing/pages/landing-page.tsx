import "@/features/landing/landing.css";

import { BetaBanner } from "@/features/landing/components/beta-banner";
import { IslandNav } from "@/features/landing/components/island-nav";
import { Hero } from "@/features/landing/components/hero";
import {
  Benefits,
  FeatureGrid,
  FinalCta,
  HowItWorks,
  ProblemSolution,
  RoleOutcomes,
} from "@/features/landing/components/sections";
import { TaglineReveal } from "@/features/landing/components/tagline-reveal";
import { Faq } from "@/features/landing/components/faq";
import { Pricing } from "@/features/landing/components/pricing";
import { Footer } from "@/features/landing/components/footer";

export default function LandingPage() {
  return (
    <div className="landing">
      {/* Title and share tags are static in index.html, where link-preview crawlers read them. */}
      <a
        href="#main"
        className="sr-only z-[60] rounded-full bg-(--lp-accent) px-3 py-2 text-sm font-semibold text-(--lp-accent-fg) focus:not-sr-only focus:fixed focus:top-4 focus:left-4"
      >
        Skip to content
      </a>
      <BetaBanner />
      <IslandNav />
      <main id="main" className="pt-20">
        <Hero />
        <ProblemSolution />
        <Benefits />
        <TaglineReveal />
        <HowItWorks />
        <FeatureGrid />
        <RoleOutcomes />
        <Pricing />
        <Faq />
        <FinalCta />
      </main>
      <Footer />
    </div>
  );
}
