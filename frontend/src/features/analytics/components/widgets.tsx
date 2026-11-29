import { motion } from "framer-motion";
import { ArrowDownRight, ArrowUpRight, Minus, TriangleAlert } from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import { Link } from "react-router-dom";

import type { Metric } from "@/features/analytics/api/analytics-api";
import { parseApiError } from "@/features/appointments/lib/api-error";
import { settle } from "@/lib/motion";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/utils/cn";

// The pieces both insight pages are built from: tinted icon tiles, stat tiles with
// a change against the previous period, titled panels, and plain-HTML charts
// (bar lists, part-of-whole strips, rings) whose values are always printed beside
// them, so colour never carries meaning alone.

type IconType = ComponentType<{ className?: string; strokeWidth?: number }>;

export type Tone = "blue" | "green" | "orange" | "violet" | "teal" | "pink" | "gray";

const TONES: Record<Tone, string> = {
  blue: "bg-primary/10 text-primary",
  green: "bg-success/12 text-success-dark dark:text-success-light",
  orange: "bg-warning/14 text-warning-darker dark:text-warning",
  violet: "bg-[#5e5ce6]/12 text-[#4a3aa7] dark:text-[#9085e9]",
  teal: "bg-[#30b0c7]/14 text-[#1a7f91] dark:text-[#5ac8da]",
  pink: "bg-[#e87ba4]/16 text-[#b8406b] dark:text-[#e87ba4]",
  gray: "bg-contrast-higher/6 text-contrast-medium",
};

/** A rounded square with an icon in it; dental artwork fills it, Lucide glyphs sit smaller. */
export function IconTile({
  icon: Icon,
  tone = "blue",
  detailed,
  compact,
  className,
}: {
  icon: IconType;
  tone?: Tone;
  /** A finely drawn dental icon, drawn a little larger than a Lucide glyph. */
  detailed?: boolean;
  compact?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center",
        compact ? "size-7 rounded-lg" : "size-9 rounded-[0.625rem]",
        TONES[tone],
        className,
      )}
      aria-hidden
    >
      <Icon
        className={compact ? (detailed ? "size-5" : "size-4") : detailed ? "size-6" : "size-[1.125rem]"}
        strokeWidth={1.8}
      />
    </span>
  );
}

/**
 * The change against the previous period. Arrows show direction; colour shows whether
 * that's good, which depends on the metric (more no-shows is worse).
 */
export function Delta({
  metric,
  goodWhen = "up",
  className,
}: {
  metric: Pick<Metric, "changePct" | "delta"> | undefined;
  goodWhen?: "up" | "down";
  className?: string;
}) {
  const change = metric?.changePct;
  if (change == null) {
    return <span className={cn("text-xs text-contrast-low", className)}>No earlier data</span>;
  }
  const flat = Math.abs(change) < 0.5;
  const up = change > 0;
  const good = flat ? null : up === (goodWhen === "up");
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 text-xs font-medium tabular-nums",
        good == null
          ? "text-contrast-medium"
          : good
            ? "text-success-dark dark:text-success-light"
            : "text-error-dark dark:text-error-light",
        className,
      )}
      title="Compared with the previous period of the same length"
    >
      <Icon className="size-3.5" strokeWidth={2.2} aria-hidden />
      {flat ? "No change" : `${Math.abs(change).toFixed(change >= 10 || change <= -10 ? 0 : 1)}%`}
      <span className="sr-only">{up ? "increase" : "decrease"} vs previous period</span>
    </span>
  );
}

interface StatTileProps {
  label: string;
  value: ReactNode;
  icon?: IconType;
  tone?: Tone;
  detailed?: boolean;
  /** A line under the value: a delta, or a plain-language breakdown. */
  footer?: ReactNode;
  to?: string;
  loading?: boolean;
  /** Tighter padding and a smaller figure, for dense dashboards. */
  compact?: boolean;
  className?: string;
}

/** A headline figure. Tiles that lead somewhere press in on pointer-down, like a button. */
export function StatTile({ label, value, icon, tone, detailed, footer, to, loading, compact, className }: StatTileProps) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        {loading ? (
          <Skeleton className="mt-1 h-3 w-20" />
        ) : (
          <span className="pt-0.5 text-xs font-medium text-contrast-medium">{label}</span>
        )}
        {icon ? (
          <IconTile icon={icon} tone={tone} detailed={detailed} compact={compact} className="-mt-0.5 -mr-0.5" />
        ) : null}
      </div>
      {loading ? (
        <>
          <Skeleton className="mt-1 h-7 w-28" />
          <Skeleton className="mt-2 h-3.5 w-36" />
        </>
      ) : (
        <>
          <span
            className={cn(
              "truncate leading-tight font-semibold tracking-[-0.022em] text-contrast-higher",
              compact ? "text-[1.375rem]" : "mt-0.5 text-[1.625rem]",
            )}
          >
            {value}
          </span>
          {footer ? (
            <div className={cn("min-h-4 truncate text-xs text-contrast-medium", compact ? "mt-0.5" : "mt-1")}>{footer}</div>
          ) : null}
        </>
      )}
    </>
  );
  const shell = cn("group-panel flex min-w-0 flex-col dark:bg-bg-light", compact ? "px-3.5 py-3" : "p-4", className);
  if (!to) return <div className={shell}>{body}</div>;
  return (
    <Link
      to={to}
      className={cn(
        shell,
        "outline-none transition-transform duration-150 ease-out active:scale-[0.985] hover:shadow-sm focus-visible:shadow-[0_0_0_0.1875rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.4)]",
      )}
    >
      {body}
    </Link>
  );
}

interface PanelProps {
  title: string;
  description?: ReactNode;
  icon?: IconType;
  tone?: Tone;
  detailed?: boolean;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Dim the content while a newer range loads over it. */
  stale?: boolean;
  /** Tighter padding and header, for dense dashboards. */
  compact?: boolean;
}

/** A titled card. */
export function Panel({ title, description, icon, tone, detailed, actions, children, className, stale, compact }: PanelProps) {
  return (
    <section className={cn("group-panel flex min-w-0 flex-col dark:bg-bg-light", compact ? "px-3.5 py-3" : "p-4", className)}>
      <header className={cn("flex items-start justify-between gap-3", compact ? "mb-3" : "mb-4")}>
        <div className={cn("flex min-w-0 items-center", compact ? "gap-2" : "gap-2.5")}>
          {icon ? <IconTile icon={icon} tone={tone} detailed={detailed} compact={compact} /> : null}
          <div className="min-w-0">
            <h2 className="truncate text-[0.9375rem] leading-snug font-semibold tracking-[-0.012em] text-contrast-higher">
              {title}
            </h2>
            {description ? (
              // One line, so panels side by side keep their headers level.
              <p className="truncate text-xs leading-snug text-contrast-medium">{description}</p>
            ) : null}
          </div>
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </header>
      <div
        className={cn(
          "flex min-h-0 flex-1 flex-col transition-opacity duration-300 ease-apple",
          stale && "opacity-55",
        )}
      >
        {children}
      </div>
    </section>
  );
}

/** A big figure with a caption, for the top of a panel. */
export function Figure({ value, caption, className }: { value: ReactNode; caption?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col", className)}>
      <span className="text-2xl leading-tight font-semibold tracking-[-0.02em] text-contrast-higher">{value}</span>
      {caption ? <span className="text-xs text-contrast-medium">{caption}</span> : null}
    </div>
  );
}

/** Label/value pairs in a row, e.g. "Paid ₹40,000 · Refunded ₹1,000". */
export function Facts({ items, className }: { items: { label: string; value: ReactNode }[]; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-[repeat(auto-fit,minmax(6.5rem,1fr))] gap-3", className)}>
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="truncate text-xs text-contrast-medium">{item.label}</dt>
          <dd className="truncate text-sm font-semibold tabular-nums text-contrast-higher">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export type BarRow = {
  key: string;
  label: ReactNode;
  value: number;
  /** What's printed at the end of the row; defaults to the value. */
  display?: ReactNode;
  color?: string;
  hint?: ReactNode;
};

/**
 * Horizontal bars, one per row, labelled and valued on the same line. Bars start
 * from a shared zero and grow in with a critically damped spring.
 */
export function BarList({
  rows,
  max,
  empty = "Nothing in this range.",
  limit,
  color = "var(--viz-1)",
}: {
  rows: BarRow[];
  max?: number;
  empty?: string;
  limit?: number;
  color?: string;
}) {
  const shown = limit ? rows.slice(0, limit) : rows;
  const top = max ?? Math.max(0, ...shown.map((r) => r.value));
  if (shown.length === 0 || top <= 0) return <EmptyNote>{empty}</EmptyNote>;
  return (
    <ul className="flex flex-col gap-3">
      {shown.map((row) => (
        <li key={row.key} className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate text-contrast-higher">{row.label}</span>
            <span className="shrink-0 font-medium tabular-nums text-contrast-higher">
              {row.display ?? row.value}
              {row.hint ? <span className="ml-1.5 font-normal text-contrast-medium">{row.hint}</span> : null}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-(--viz-track)">
            <motion.div
              className="h-full origin-left rounded-full"
              style={{ backgroundColor: row.color ?? color, width: `${Math.max(1.5, (row.value / top) * 100)}%` }}
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={settle}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

export type Part = { key: string; label: string; value: number; color: string; display?: ReactNode };

/**
 * A part-of-whole strip: one row of segments separated by a 2px surface gap, with a
 * legend that names and values every part.
 */
export function SegmentBar({
  parts,
  empty = "Nothing to show yet.",
  legend = "grid",
  className,
}: {
  parts: Part[];
  empty?: string;
  legend?: "grid" | "inline";
  className?: string;
}) {
  const total = parts.reduce((sum, p) => sum + Math.max(0, p.value), 0);
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div
        className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-(--viz-track)"
        role="img"
        aria-label={parts.map((p) => `${p.label}: ${p.value}`).join(", ")}
      >
        {total > 0
          ? parts
              .filter((p) => p.value > 0)
              .map((p) => (
                <motion.div
                  key={p.key}
                  title={`${p.label}: ${typeof p.display === "string" ? p.display : p.value}`}
                  className="h-full min-w-1"
                  style={{ backgroundColor: p.color }}
                  initial={{ flexGrow: 0 }}
                  animate={{ flexGrow: p.value }}
                  transition={settle}
                />
              ))
          : null}
      </div>
      {total > 0 ? (
        <ul
          className={cn(
            legend === "grid"
              ? "grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-x-4 gap-y-2"
              : "flex flex-wrap gap-x-4 gap-y-1.5",
          )}
        >
          {parts.map((p) => (
            <li key={p.key} className="flex min-w-0 items-center gap-2 text-xs">
              <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: p.color }} aria-hidden />
              <span className="truncate text-contrast-medium">{p.label}</span>
              <span className="ml-auto font-medium tabular-nums text-contrast-higher">{p.display ?? p.value}</span>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyNote className="py-2">{empty}</EmptyNote>
      )}
    </div>
  );
}

/** A thin horizontal meter for a 0–100 rate, with the value beside it. */
export function Meter({ value, color = "var(--viz-1)", className }: { value: number | null; color?: string; className?: string }) {
  const v = value == null ? 0 : Math.min(100, Math.max(0, value));
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="h-1.5 min-w-10 flex-1 overflow-hidden rounded-full bg-(--viz-track)">
        <motion.div
          className="h-full origin-left rounded-full"
          style={{ backgroundColor: color, width: `${v}%` }}
          initial={{ scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={settle}
        />
      </div>
      <span className="w-10 shrink-0 text-right text-xs font-medium tabular-nums text-contrast-higher">
        {value == null ? "—" : `${Math.round(value)}%`}
      </span>
    </div>
  );
}

/** An activity-style ring for one rate, with the figure in its centre. */
export function Ring({
  value,
  label,
  color = "var(--viz-1)",
  size = 112,
}: {
  value: number | null;
  label?: string;
  color?: string;
  size?: number;
}) {
  const stroke = Math.round(size / 9);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = value == null ? 0 : Math.min(100, Math.max(0, value));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={`${label ?? "Rate"}: ${value == null ? "no data" : `${Math.round(v)}%`}`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--viz-track)" strokeWidth={stroke} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c * (1 - v / 100) }}
          transition={{ type: "spring", bounce: 0, duration: 0.9 }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-xl leading-none font-semibold tracking-tight text-contrast-higher">
          {value == null ? "—" : `${Math.round(v)}%`}
        </span>
        {label ? <span className="mt-1 text-2xs text-contrast-medium">{label}</span> : null}
      </div>
    </div>
  );
}

export function EmptyNote({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("py-6 text-center text-sm text-contrast-medium", className)}>{children}</p>;
}

/** Placeholder for a panel whose data is on its way. */
export function PanelSkeleton({ className, rows = 4 }: { className?: string; rows?: number }) {
  return (
    <div className={cn("group-panel flex flex-col gap-3 p-4 dark:bg-bg-light", className)} aria-busy="true">
      <div className="flex items-center gap-2.5">
        <Skeleton className="size-9 rounded-[0.625rem]" />
        <Skeleton className="h-4 w-32" />
      </div>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-4" style={{ width: `${88 - i * 12}%` }} />
      ))}
    </div>
  );
}

/** A failed load. Permission problems say so plainly and don't offer a retry that can't work. */
export function LoadError({ error, onRetry, what = "this report" }: { error: unknown; onRetry: () => void; what?: string }) {
  const failure = parseApiError(error, `Couldn't load ${what}.`);
  const forbidden = failure.status === 403;
  return (
    <div
      role="alert"
      className="group-panel flex min-h-56 flex-col items-center justify-center gap-2 p-6 text-center dark:bg-bg-light"
    >
      <div className="mb-1 grid size-12 place-items-center rounded-xl bg-contrast-higher/6 text-contrast-medium">
        <TriangleAlert className="size-6" strokeWidth={1.6} />
      </div>
      <p className="text-sm font-semibold text-contrast-higher">
        {forbidden ? "Not available for your role" : `Couldn't load ${what}`}
      </p>
      <p className="max-w-sm text-sm text-contrast-medium">{failure.message}</p>
      {forbidden || failure.status === 401 ? null : (
        <Button variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}
