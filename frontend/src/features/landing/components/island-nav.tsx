import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import PredentLogo from "@/assets/predent-icon-teal.svg?react";
import { cn } from "@/utils/cn";
import { hasSession } from "@/features/auth/lib/session";
import { CtaLink } from "@/features/landing/components/cta-link";
import {
  EASE_CLASS,
  HERO,
  LOGIN_PATH,
  NAV_LINKS,
  SIGNUP_PATH,
} from "@/features/landing/lib/content";

const STAGGER = ["delay-100", "delay-150", "delay-200", "delay-300", "delay-500"];

export function Logo() {
  return (
    <Link
      to="/"
      aria-current="page"
      className="flex items-center gap-2 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-(--lp-accent)"
    >
      {/* Inline: brand teal, white in dark mode, from one drawing. */}
      <PredentLogo aria-hidden className="h-6 w-auto shrink-0 text-[#025B67] dark:text-white" />
      <span className="text-lg leading-none font-semibold tracking-[-0.018em]">Predent</span>
    </Link>
  );
}

export function IslandNav() {
  const [open, setOpen] = useState(false);
  // A returning user goes straight back in; sign in forwards them home.
  const signedIn = hasSession();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open]);

  const close = () => setOpen(false);

  return (
    <header className="fixed inset-x-0 top-8 z-50 px-4">
      <nav
        aria-label="Main"
        className={cn(
          "relative z-20 mx-auto mt-6 flex w-max max-w-full items-center gap-6 rounded-full border border-(--lp-border) py-2 pr-2 pl-4 backdrop-blur-xl",
          "bg-white/70 dark:bg-black/60",
        )}
      >
        <Logo />
        <ul className="hidden items-center gap-1 md:flex">
          {NAV_LINKS.map((link) => (
            <li key={link.href}>
              <a
                href={link.href}
                className={cn(
                  "rounded-full px-3 py-2 text-sm text-(--lp-muted) outline-none hover:bg-(--lp-surface) hover:text-(--lp-accent) focus-visible:ring-2 focus-visible:ring-(--lp-accent)",
                  EASE_CLASS,
                )}
              >
                {link.label}
              </a>
            </li>
          ))}
        </ul>
        <div className="hidden items-center gap-1 md:flex">
          {!signedIn && (
            <CtaLink to={LOGIN_PATH} size="header" variant="ghost">
              Sign in
            </CtaLink>
          )}
          <CtaLink to={signedIn ? LOGIN_PATH : SIGNUP_PATH} size="header">
            {signedIn ? "Open dashboard" : HERO.cta}
          </CtaLink>
        </div>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="landing-menu"
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen((v) => !v)}
          className="relative size-10 rounded-full outline-none hover:bg-(--lp-surface) focus-visible:ring-2 focus-visible:ring-(--lp-accent) md:hidden"
        >
          <span
            aria-hidden
            className={cn(
              "absolute left-3 h-0.5 w-4 rounded-full bg-(--lp-accent)",
              EASE_CLASS,
              open ? "top-[19px] rotate-45" : "top-[15px]",
            )}
          />
          <span
            aria-hidden
            className={cn(
              "absolute left-3 h-0.5 w-4 rounded-full bg-(--lp-accent)",
              EASE_CLASS,
              open ? "top-[19px] -rotate-45" : "top-[23px]",
            )}
          />
        </button>
      </nav>

      <div
        id="landing-menu"
        inert={!open}
        className={cn(
          "fixed inset-0 z-10 flex flex-col justify-center px-8 backdrop-blur-3xl md:hidden",
          "bg-white/80 dark:bg-black/80",
          EASE_CLASS,
          open ? "visible opacity-100" : "invisible opacity-0",
        )}
      >
        <ul className="flex flex-col gap-4">
          {[...NAV_LINKS, { label: "Sign in", href: LOGIN_PATH }].map((link, i) => (
            <li key={link.href} className="overflow-hidden">
              {link.href.startsWith("#") ? (
                <a
                  href={link.href}
                  onClick={close}
                  className={cn(
                    "block text-4xl font-semibold outline-none focus-visible:underline",
                    EASE_CLASS,
                    STAGGER[i],
                    open ? "translate-y-0 opacity-100" : "translate-y-12 opacity-0",
                  )}
                >
                  {link.label}
                </a>
              ) : (
                <Link
                  to={link.href}
                  onClick={close}
                  className={cn(
                    "block text-4xl font-semibold text-(--lp-muted) outline-none focus-visible:underline",
                    EASE_CLASS,
                    STAGGER[i],
                    open ? "translate-y-0 opacity-100" : "translate-y-12 opacity-0",
                  )}
                >
                  {link.label}
                </Link>
              )}
            </li>
          ))}
        </ul>
        <div
          className={cn(
            "mt-12",
            EASE_CLASS,
            STAGGER[4],
            open ? "translate-y-0 opacity-100" : "translate-y-12 opacity-0",
          )}
        >
          <CtaLink to={signedIn ? LOGIN_PATH : SIGNUP_PATH} onClick={close}>
            {signedIn ? "Open dashboard" : HERO.cta}
          </CtaLink>
        </div>
      </div>
    </header>
  );
}
