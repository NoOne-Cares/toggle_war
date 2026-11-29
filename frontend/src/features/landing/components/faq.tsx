import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Reveal } from "@/features/landing/components/reveal";
import { SectionHeading } from "@/features/landing/components/sections";
import { FAQ } from "@/features/landing/lib/content";

// Also emitted as FAQPage structured data for search and answer engines.
const FAQ_SCHEMA = JSON.stringify({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQ.map(({ q, a }) => ({
    "@type": "Question",
    name: q,
    acceptedAnswer: { "@type": "Answer", text: a },
  })),
});

export function Faq() {
  return (
    <section id="faq" aria-labelledby="faq-heading" className="px-4 py-16 md:px-8 md:py-24">
      <div className="mx-auto max-w-[768px]">
        <SectionHeading id="faq-heading" eyebrow="FAQ" title="Questions clinics ask before they switch" />
        <Reveal className="mt-12">
          <Accordion
            type="single"
            collapsible
            className="rounded-2xl border border-(--lp-border) bg-(--lp-card) px-6"
          >
            {FAQ.map(({ q, a }) => (
              <AccordionItem key={q} value={q} className="border-(--lp-border)">
                <AccordionTrigger className="py-6 text-base font-semibold hover:no-underline">
                  {q}
                </AccordionTrigger>
                <AccordionContent className="pb-6 text-base text-(--lp-muted)">
                  {a}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </Reveal>
      </div>
      <script type="application/ld+json">{FAQ_SCHEMA}</script>
    </section>
  );
}
