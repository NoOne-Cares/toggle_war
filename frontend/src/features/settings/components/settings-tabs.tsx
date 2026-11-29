import { NavLink } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { Building2, CreditCard, Palette, UserRound, type LucideIcon } from "lucide-react";

import { isOrgAdmin } from "@/features/auth/lib/session";
import { quickFade, settle } from "@/lib/motion";
import { useAppSelector } from "@/store/hooks";
import { cn } from "@/utils/cn";

interface SettingsTab {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Match only this exact path (the index tab). */
  end?: boolean;
  /** Shown to Org Admins only. */
  adminOnly?: boolean;
}

// Each tab is its own URL, so it can be linked to, bookmarked and reached with Back.
const SETTINGS_TABS: SettingsTab[] = [
  { to: "/me", label: "Profile", icon: UserRound, end: true },
  {
    to: "/me/organization",
    label: "Organization",
    icon: Building2,
    adminOnly: true,
  },
  {
    to: "/me/billing",
    label: "Plan & billing",
    icon: CreditCard,
    adminOnly: true,
  },
  { to: "/me/appearance", label: "Appearance", icon: Palette },
];

// A segmented control built from links. NavLink marks the current one with
// aria-current="page"; the raised pill glides between tabs on a spring.
export function SettingsTabs() {
  const reduceMotion = useReducedMotion();
  const admin = isOrgAdmin(useAppSelector((s) => s.auth.user));
  const tabs = SETTINGS_TABS.filter((tab) => admin || !tab.adminOnly);

  return (
    <nav
      aria-label="Settings sections"
      className="max-w-full shrink-0 overflow-x-auto"
    >
      <ul className="flex h-9 w-full min-w-max items-center rounded-lg bg-contrast-higher/6 p-0.5 sm:w-fit">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <li key={tab.to} className="flex h-full flex-1 sm:flex-none">
              <NavLink
                to={tab.to}
                end={tab.end}
                className={({ isActive }) =>
                  cn(
                    "relative inline-flex h-full flex-1 items-center justify-center gap-1.5 rounded-md px-4 text-sm font-medium tracking-[-0.006em] whitespace-nowrap outline-none",
                    "transition-colors duration-200 ease-apple",
                    "focus-visible:shadow-[0_0_0_0.1875rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.4)]",
                    isActive
                      ? "text-contrast-higher"
                      : "text-contrast-medium hover:text-contrast-higher",
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <motion.span
                        layoutId="settings-tab"
                        transition={reduceMotion ? quickFade : settle}
                        className="absolute inset-0 rounded-md bg-bg-light shadow-[0_0_0_0.0625rem_var(--color-border),0_0.0625rem_0.125rem_hsl(0_0%_0%/0.1)] dark:bg-contrast-higher/16 dark:shadow-none"
                      />
                    )}
                    <Icon className="relative size-4" strokeWidth={1.9} />
                    <span className="relative">{tab.label}</span>
                  </>
                )}
              </NavLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
