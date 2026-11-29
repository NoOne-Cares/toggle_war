import type { ReactNode } from "react";

import { ActivityIndicator } from "@/components/ui/activity-indicator";
import { cn } from "@/utils/cn";

// System Settings-style building blocks for the workflow panel: a caption outside,
// rows inside one rounded surface, hairlines inset past the leading icon.

export function GroupCaption({
  children,
  trailing,
  className,
}: {
  children: ReactNode;
  trailing?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-baseline justify-between gap-2 px-3 pb-1.5", className)}>
      <h3 className="text-2xs font-semibold tracking-[0.04em] text-contrast-medium uppercase">
        {children}
      </h3>
      {trailing}
    </div>
  );
}

export function InsetGroup({
  children,
  className,
  ...rest
}: React.ComponentProps<"ul">) {
  return (
    <ul
      className={cn(
        "overflow-hidden rounded-xl bg-bg-light shadow-[0_0_0_0.0625rem_var(--color-border),var(--shadow-xs)] dark:bg-contrast-higher/[0.05] dark:shadow-none",
        // Hairlines between rows, inset to line up with the text rather than the icon.
        "[&>li+li]:before:absolute [&>li+li]:before:top-0 [&>li+li]:before:right-0 [&>li+li]:before:left-12 [&>li+li]:before:h-px [&>li+li]:before:bg-border",
        className,
      )}
      {...rest}
    >
      {children}
    </ul>
  );
}

/** A tinted rounded square holding a row's icon, the way Settings marks each row. */
export function RowIcon({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span
      aria-hidden
      className="grid size-7 shrink-0 place-items-center rounded-lg [&_svg]:size-4"
      style={{ color, backgroundColor: `color-mix(in srgb, ${color} 14%, transparent)` }}
    >
      {children}
    </span>
  );
}

export function InsetRow({
  icon,
  title,
  detail,
  trailing,
  muted,
  className,
}: {
  icon?: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  trailing?: ReactNode;
  muted?: boolean;
  className?: string;
}) {
  return (
    <li className={cn("relative flex min-h-12 items-center gap-3 px-3 py-2", className)}>
      {icon}
      <div className="min-w-0 flex-1">
        <p
          className={cn(
            "truncate text-sm leading-snug",
            muted ? "text-contrast-medium" : "text-contrast-higher",
          )}
        >
          {title}
        </p>
        {detail ? (
          <p className="truncate text-xs leading-snug text-contrast-medium">{detail}</p>
        ) : null}
      </div>
      {trailing}
    </li>
  );
}

/** A list still loading: the spinner and words the users table shows, centred in its place. */
export function LoadingState({ label, className }: { label: string; className?: string }) {
  return (
    <div
      aria-busy="true"
      className={cn("flex flex-col items-center justify-center gap-2 py-6 text-center", className)}
    >
      <ActivityIndicator className="size-6" label={label} />
      <p className="text-sm text-contrast-medium">{label}…</p>
    </div>
  );
}
