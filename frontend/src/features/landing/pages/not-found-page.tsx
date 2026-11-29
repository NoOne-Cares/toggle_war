import "@/features/landing/landing.css";

import { motion, useReducedMotion } from "framer-motion";
import { useLocation } from "react-router-dom";

import { CtaLink } from "@/features/landing/components/cta-link";
import { Logo } from "@/features/landing/components/island-nav";
import { EASE, LOGIN_PATH } from "@/features/landing/lib/content";
import { hasSession } from "@/features/auth/lib/session";

const enter = (delay: number) => ({
  initial: { opacity: 0, y: 64, filter: "blur(12px)" },
  animate: { opacity: 1, y: 0, filter: "blur(0px)" },
  transition: { duration: 1, ease: EASE, delay },
});

// The "0" in 404: the Predent tooth, wobbling like it is loose.
function LooseTooth() {
  const reduce = useReducedMotion();
  return (
    <motion.span
      aria-hidden
      className="inline-grid cursor-grab place-items-center active:cursor-grabbing"
      animate={reduce ? undefined : { rotate: [0, -8, 6, -4, 0], y: [0, -6, 0] }}
      transition={{ duration: 2.4, ease: EASE, repeat: Infinity, repeatDelay: 0.8 }}
      whileHover={reduce ? undefined : { scale: 1.08, rotate: 12 }}
      whileTap={reduce ? undefined : { scale: 0.92, rotate: -20 }}
      drag={!reduce}
      dragSnapToOrigin
      dragTransition={{ bounceStiffness: 300, bounceDamping: 12 }}
    >
      <img
        src="/predent-icon-teal.svg"
        alt=""
        draggable={false}
        className="h-20 w-auto select-none md:h-28 dark:hidden"
      />
      <img
        src="/predent-icon-white.svg"
        alt=""
        draggable={false}
        className="hidden h-20 w-auto select-none md:h-28 dark:block"
      />
    </motion.span>
  );
}

export default function NotFoundPage() {
  const { pathname } = useLocation();
  // A signed-in user's way back is the app, which sign-in forwards them to.
  const signedIn = hasSession();

  return (
    <div className="landing flex flex-col px-4 py-12 md:px-8">
      <title>Page not found · Predent</title>
      <meta name="robots" content="noindex" />

      <div className="mx-auto w-full max-w-6xl">
        <Logo />
      </div>

      <main className="mx-auto flex w-full max-w-[680px] flex-1 flex-col items-center justify-center py-16 text-center">
        <motion.p
          {...enter(0)}
          className="flex items-center gap-2 text-8xl font-semibold tracking-tight text-(--lp-accent) tabular-nums md:text-9xl"
        >
          <span aria-hidden>4</span>
          <LooseTooth />
          <span aria-hidden>4</span>
          <span className="sr-only">Error 404</span>
        </motion.p>

        <motion.h1
          {...enter(0.08)}
          className="lp-hero-heading mt-8 text-4xl font-semibold tracking-tight md:text-5xl"
        >
          This tooth is not
          <br />
          on our chart
        </motion.h1>

        <motion.p {...enter(0.16)} className="mt-6 text-lg text-(--lp-muted)">
          We checked all four quadrants, adult and child. The page at{" "}
          <code className="rounded-md bg-(--lp-surface) px-2 py-0.5 font-mono text-base break-all text-(--lp-fg)">
            {pathname}
          </code>{" "}
          was never charted, or it was extracted.
        </motion.p>

        <motion.div
          {...enter(0.24)}
          className="mt-8 flex flex-wrap items-center justify-center gap-2"
        >
          <CtaLink to="/">Back to home</CtaLink>
          <CtaLink to={LOGIN_PATH} variant="ghost">
            {signedIn ? "Back to your clinic" : "Sign in"}
          </CtaLink>
        </motion.div>

        <motion.p {...enter(0.4)} className="mt-12 text-sm text-(--lp-muted)">
          Tip: the tooth is loose. Give it a wiggle.
        </motion.p>
      </main>
    </div>
  );
}
