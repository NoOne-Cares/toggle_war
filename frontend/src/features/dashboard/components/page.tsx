import type { ReactNode } from "react";

import { cn } from "@/utils/cn";

// Page-level building blocks: a large title, labelled sections, and grouped
// rows in the style of System Settings.

interface PageProps {
  title: string;
  description?: string;
  actions?: ReactNode;
  /**
   * Fit the page exactly to the visible area, so a child (a table) can scroll
   * inside it instead of the page growing. Regular pages grow with their content.
   */
  fill?: boolean;
  /** Extra classes for the page column, e.g. a tighter gap for a table page. */
  className?: string;
  children: ReactNode;
}

// Visible height minus the toolbar and the layout's top and bottom padding
// (0.5rem each), the same as the appointments and treatment pages.
const FILL_HEIGHT = "h-[calc(100dvh-var(--toolbar-height)-1rem)] min-h-112";

export function Page({
  title,
  description,
  actions,
  fill,
  className,
  children,
}: PageProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-(--page-gap) animate-in fade-in-0 slide-in-from-bottom-1 duration-300 [animation-timing-function:var(--ease-apple)]",
        fill ? FILL_HEIGHT : "flex-1",
        className,
      )}
    >
      <header className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-end sm:gap-4">
        <div className="min-w-0">
          <h1 className="text-title leading-tight tracking-tight">{title}</h1>
          {description ? (
            <p className="mt-1 text-sm max-sm:text-[0.75rem] text-contrast-medium">
              {description}
            </p>
          ) : null}
        </div>
        {actions ? (
          <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>
        ) : null}
      </header>
      {children}
    </div>
  );
}

interface SectionProps {
  title?: string;
  description?: string;
  children: ReactNode;
  className?: string;
}

export function Section({
  title,
  description,
  children,
  className,
}: SectionProps) {
  return (
    <section className={cn("flex flex-col gap-2", className)}>
      {title ? (
        <div className="px-1">
          <h2 className="text-sm font-semibold tracking-[-0.006em] text-contrast-higher">
            {title}
          </h2>
          {description ? (
            <p className="text-xs max-sm:text-[0.75rem] text-contrast-medium">
              {description}
            </p>
          ) : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

// An inset panel whose rows are separated by hairlines.
export function SettingsGroup({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "group-panel divide-y divide-border overflow-hidden dark:bg-bg-light h-full",
        className,
      )}
    >
      {children}
    </div>
  );
}

interface SettingsRowProps {
  label: string;
  description?: string;
  children?: ReactNode;
}

export function SettingsRow({
  label,
  description,
  children,
}: SettingsRowProps) {
  return (
    <div className="flex min-h-12 flex-col items-start justify-center gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:py-2.5">
      <div className="min-w-0">
        <p className="text-sm leading-snug text-contrast-higher">{label}</p>
        {description ? (
          <p className="text-xs max-sm:text-[0.75rem] leading-snug text-contrast-medium">
            {description}
          </p>
        ) : null}
      </div>
      {children ? (
        <div className="flex max-w-full min-w-0 shrink-0 items-center text-sm text-contrast-medium max-sm:w-full max-sm:flex-wrap">
          {children}
        </div>
      ) : null}
    </div>
  );
}
