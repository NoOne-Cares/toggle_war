import { useRef } from "react";
import {
  cubicBezier,
  motion,
  useReducedMotion,
  useScroll,
  useTransform,
  type MotionValue,
} from "framer-motion";

import { EASE, TAGLINE } from "@/features/landing/lib/content";

const ease = cubicBezier(...EASE);

// Each line's words, plus where the line starts in reading order.
const LINES = TAGLINE.map((line, i) => ({
  words: line.split(" "),
  offset: TAGLINE.slice(0, i).join(" ").split(" ").filter(Boolean).length,
}));
const TOTAL_WORDS = TAGLINE.join(" ").split(" ").length;

function Word({
  word,
  index,
  total,
  progress,
}: {
  word: string;
  index: number;
  total: number;
  progress: MotionValue<number>;
}) {
  // Each word owns an equal slice of the scroll range and lights up in
  // reading order as the section crosses the middle of the viewport.
  const start = index / total;
  const opacity = useTransform(progress, [start, start + 1 / total], [0.28, 1], {
    ease,
  });
  return <motion.span style={{ opacity }}>{word} </motion.span>;
}

export function TaglineReveal() {
  const ref = useRef<HTMLElement>(null);
  const reduce = useReducedMotion();
  // useScroll is driven by requestAnimationFrame, not a scroll listener.
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start 75%", "end 45%"],
  });

  return (
    <section ref={ref} aria-label="What Predent promises" className="px-4 py-24 md:px-8">
      <p className="mx-auto max-w-[680px] text-4xl text-(--lp-accent) font-semibold tracking-tight md:text-5xl">
        {LINES.map(({ words, offset }, li) => (
          <span key={li} className="block">
            {words.map((word, wi) =>
              reduce ? (
                <span key={wi}>{word} </span>
              ) : (
                <Word
                  key={wi}
                  word={word}
                  index={offset + wi}
                  total={TOTAL_WORDS}
                  progress={scrollYProgress}
                />
              ),
            )}
          </span>
        ))}
      </p>
    </section>
  );
}
