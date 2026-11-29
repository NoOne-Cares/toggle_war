import "@/features/landing/landing.css";

import { ArrowLeftIcon } from "@phosphor-icons/react";

import { CtaLink } from "@/features/landing/components/cta-link";
import { Logo } from "@/features/landing/components/island-nav";

// Stand-in so footer links never dead-end.
// TODO(launch): replace with the real policy text.
export default function LegalPage({ title }: { title: string }) {
  return (
    <div className="landing flex flex-col px-4 py-12 md:px-8">
      <title>{`${title} · Predent`}</title>
      <div className="mx-auto flex w-full max-w-[680px] flex-col gap-8">
        <Logo />
        <main className="flex flex-col gap-4">
          <h1 className="text-4xl font-semibold tracking-tight">{title}</h1>
          <p className="text-lg text-(--lp-muted)">
            This page is being written. It will set out how Predent collects,
            stores and deletes clinic and patient data.
          </p>
        </main>
        <CtaLink to="/" variant="ghost" className="-ml-3 w-max">
          <ArrowLeftIcon aria-hidden weight="bold" className="size-4" />
          Back to home
        </CtaLink>
      </div>
    </div>
  );
}
