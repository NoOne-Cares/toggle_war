import type { ReactNode } from "react";
import { Outlet } from "react-router-dom";
import { motion, type Variants } from "framer-motion";
import { settle } from "@/lib/motion";

interface AuthCardProps {
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
}

export function AuthLayout() {
  return (
    <main className="h-dvh w-full flex flex-col items-center overflow-y-auto px-7 relative">
      {/* Decorative gradient background */}
      <div
        aria-hidden
        className="pointer-events-none absolute top-0 inset-x-0 h-64 -z-10"
        style={{
          background: `linear-gradient(
            90deg,
            transparent 0%,
            rgba(250, 137, 65, 0.4) 12%,
            rgba(239, 97, 108, 0.35) 28%,
            rgba(203, 68, 166, 0.38) 40%,
            rgba(178, 68, 191, 0.32) 50%,
            rgba(63, 113, 246, 0.28) 62%,
            rgba(8, 143, 255, 0.35) 75%,
            transparent 100%
          )`,
          maskImage:
            "linear-gradient(to bottom, black 0%, rgba(0,0,0,0.6) 20%, rgba(0,0,0,0.25) 40%, transparent 65%)",
          WebkitMaskImage:
            "linear-gradient(to bottom, black 0%, rgba(0,0,0,0.6) 20%, rgba(0,0,0,0.25) 40%, transparent 65%)",
          filter: "blur(3.75rem)",
        }}
      />

      <div className="sticky top-0 z-10 w-full flex flex-col items-center justify-center py-8">
        {/* <div>Predent</div> */}
      </div>
      <div className="w-full max-w-2xs flex-1 flex items-center justify-center pb-xl">
        <div className="w-full">
          <Outlet />
        </div>
      </div>
    </main>
  );
}

// Content arrives in reading order, each piece settling on a critically
// damped spring. Reduced motion (MotionConfig) keeps the fade, drops the slide.
const container: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.06 } },
};
const item: Variants = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0, transition: settle },
};

export function AuthCard({
  title,
  description,
  children,
  footer,
}: AuthCardProps) {
  return (
    <motion.section
      className="w-full"
      variants={container}
      initial="hidden"
      animate="show"
    >
      <motion.header variants={item} className="mb-md w-full text-center">
        <h1 className="mb-md text-2xl leading-none">{title}</h1>
        {description && (
          <p className="text-sm max-sm:text-[0.75rem] text-contrast-medium text-balance">
            {description}
          </p>
        )}
      </motion.header>
      <motion.div variants={item} className="w-full">
        {children}
      </motion.div>
      {footer && (
        <motion.footer
          variants={item}
          className="mt-md w-full text-center text-sm"
        >
          {footer}
        </motion.footer>
      )}
    </motion.section>
  );
}
