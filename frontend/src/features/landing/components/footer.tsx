import { Link } from "react-router-dom";

import { cn } from "@/utils/cn";
import { Logo } from "@/features/landing/components/island-nav";
import { EASE_CLASS, LOGIN_PATH, NAV_LINKS, SIGNUP_PATH, SUPPORT_EMAIL } from "@/features/landing/lib/content";

const linkClass = cn(
  "rounded-sm text-sm text-(--lp-muted) outline-none hover:text-(--lp-accent) focus-visible:ring-2 focus-visible:ring-(--lp-accent)",
  EASE_CLASS,
);

export function Footer() {
  return (
    <footer className="border-t border-(--lp-border) px-4 py-12 md:px-8">
      <div className="mx-auto flex max-w-6xl flex-col gap-8 md:flex-row md:items-start md:justify-between">
        <div className="flex flex-col gap-3">
          <Logo />
          <p className="max-w-[320px] text-sm text-(--lp-muted)">
            Scheduling, charting, treatment plans and billing for dental clinics.
          </p>
        </div>
        <nav aria-label="Footer" className="grid grid-cols-2 gap-x-16 gap-y-3 sm:grid-cols-3">
          {NAV_LINKS.map((link) => (
            <a key={link.href} href={link.href} className={linkClass}>
              {link.label}
            </a>
          ))}
          <Link to={SIGNUP_PATH} className={linkClass}>
            Start free trial
          </Link>
          <Link to={LOGIN_PATH} className={linkClass}>
            Sign in
          </Link>
          <a href={`mailto:${SUPPORT_EMAIL}`} className={linkClass}>
            {SUPPORT_EMAIL}
          </a>
          <Link to="/privacy" className={linkClass}>
            Privacy policy
          </Link>
          <Link to="/terms" className={linkClass}>
            Terms of service
          </Link>
        </nav>
      </div>
      <p className="mx-auto mt-12 max-w-6xl text-xs text-(--lp-muted)">
        © {new Date().getFullYear()} Predent. All rights reserved.
      </p>
    </footer>
  );
}
