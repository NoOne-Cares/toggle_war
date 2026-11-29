import type { ReactNode } from "react";

import { cn } from "@/utils/cn";

// Static recreations of real Predent screens with sample data. They are
// decorative, so assistive tech gets one label instead of every cell.
export function MockupCard({
  label,
  title,
  meta,
  children,
  className,
}: {
  label: string;
  title: string;
  meta?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <figure
      role="img"
      aria-label={label}
      className={cn(
        "rounded-2xl border border-(--lp-border) bg-(--lp-card) p-2 shadow-[0_24px_64px_-24px_rgb(0_0_0/0.25)]",
        className,
      )}
    >
      <div aria-hidden className="rounded-lg bg-(--lp-surface) p-4">
        <div className="mb-4 flex items-center justify-between gap-3">
          <p className="text-sm font-semibold">{title}</p>
          {meta && <div className="text-xs text-(--lp-muted)">{meta}</div>}
        </div>
        {children}
      </div>
    </figure>
  );
}
