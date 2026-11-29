import { format } from "date-fns";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight, CircleCheck, type LucideIcon } from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import { Link } from "react-router-dom";

import type { Metric } from "@/features/analytics/api/analytics-api";
import { Delta, IconTile } from "@/features/analytics/components/widgets";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/utils/cn";

// The building blocks the clinic overview and a doctor's overview share, so the two
// pages read as one product: the same tiles, the same day timeline, the same trend
// card and the same "needs attention" list. Colour is reserved for meaning: the
// brand blue marks what's live, and only warnings and errors get their own hues.

type IconType = ComponentType<{ className?: string; strokeWidth?: number }>;

const FOCUS =
  "outline-none focus-visible:shadow-[0_0_0_0.1875rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.4)]";

// ---- Headline figures ------------------------------------------------------------------

/** One headline figure for today. Every tile looks alike; only a warning in the footer is coloured. */
export function Kpi({
  label,
  value,
  icon,
  detailed,
  footer,
  to,
}: {
  label: string;
  value: ReactNode;
  icon: IconType;
  detailed?: boolean;
  footer?: ReactNode;
  to?: string;
}) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0 text-sm leading-tight font-medium text-balance text-contrast-medium">{label}</span>
        <IconTile icon={icon} detailed={detailed} compact />
      </div>
      <span className="mt-3 truncate text-xl leading-none font-semibold tracking-tight tabular-nums text-contrast-higher">
        {value}
      </span>
      {footer ? <div className="mt-2 min-h-4 truncate text-xs text-contrast-medium">{footer}</div> : null}
    </>
  );
  const shell = "group-panel flex min-w-0 flex-col p-4 dark:bg-bg-light";
  if (!to) return <div className={shell}>{body}</div>;
  return (
    <Link
      to={to}
      className={cn(
        shell,
        FOCUS,
        "transition-[transform,box-shadow] duration-200 ease-apple hover:shadow-[var(--shadow-md)] active:scale-[0.985]",
      )}
    >
      {body}
    </Link>
  );
}

export function KpiSkeleton() {
  return (
    <div className="group-panel flex flex-col p-4 dark:bg-bg-light" aria-hidden>
      <div className="flex items-center justify-between">
        <Skeleton className="h-3.5 w-24" />
        <Skeleton className="size-7 rounded-lg" />
      </div>
      <Skeleton className="mt-2 h-7 w-20" />
      <Skeleton className="mt-2 h-3 w-32" />
    </div>
  );
}

// ---- Cards ---------------------------------------------------------------------------------

/** The one card every overview section sits in: a title row, then the content. */
export function Card({
  title,
  description,
  icon,
  detailed,
  action,
  children,
  className,
}: {
  title: string;
  description?: ReactNode;
  icon?: IconType;
  detailed?: boolean;
  action?: { to: string; label: string };
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("group-panel flex min-w-0 flex-col p-4 dark:bg-bg-light", className)}>
      <header className="mb-4 flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {icon ? <IconTile icon={icon} detailed={detailed} compact /> : null}
          <div className="min-w-0">
            <h2 className="truncate text-base leading-tight font-semibold text-contrast-higher">{title}</h2>
            {description ? <p className="truncate text-xs text-contrast-medium">{description}</p> : null}
          </div>
        </div>
        {action ? (
          <Link
            to={action.to}
            className={cn(
              FOCUS,
              "group -my-1 -mr-1 inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-sm font-medium text-primary transition-colors duration-150 hover:bg-primary/10 active:bg-primary/15",
            )}
          >
            {action.label}
            <ArrowRight className="size-3.5 transition-transform duration-200 ease-apple group-hover:translate-x-0.5" aria-hidden />
          </Link>
        ) : null}
      </header>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </section>
  );
}

/** A row of small figures, separated by hairlines. */
export function Counts({ items }: { items: { label: string; value: number; tone?: "warning" | "live" }[] }) {
  return (
    <dl className="grid grid-cols-2 gap-y-3 sm:grid-cols-4 sm:divide-x sm:divide-border">
      {items.map((item) => (
        <div key={item.label} className="min-w-0 sm:px-4 sm:first:pl-0 sm:last:pr-0">
          <dd
            className={cn(
              "text-lg leading-none font-semibold tracking-tight tabular-nums",
              item.value > 0 && item.tone === "warning"
                ? "text-warning-darker dark:text-warning"
                : item.value > 0 && item.tone === "live"
                  ? "text-primary"
                  : "text-contrast-higher",
            )}
          >
            {item.value}
          </dd>
          <dt className="mt-1 truncate text-xs text-contrast-medium">{item.label}</dt>
        </div>
      ))}
    </dl>
  );
}

/** "Running 12 min late", for a doctor's chair. */
export function LateChip({ minutes }: { minutes: number }) {
  if (minutes <= 0) return null;
  return (
    <span className="inline-flex shrink-0 items-center rounded-full bg-warning/14 px-2 py-0.5 text-2xs font-semibold text-warning-darker tabular-nums dark:text-warning">
      {minutes} min late
    </span>
  );
}

/** A pulsing dot for whoever is in the chair right now. */
export function LiveDot() {
  return (
    <span className="relative flex size-2 shrink-0" aria-hidden>
      <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-50 motion-reduce:hidden" />
      <span className="relative inline-flex size-2 rounded-full bg-primary" />
    </span>
  );
}

// ---- Day timeline --------------------------------------------------------------------------

export type TimelineItem = {
  id: string;
  start: Date;
  end: Date;
  status: string;
  title: string;
  detail?: string;
  onOpen?: () => void;
};

export type TimelineRow = {
  id: string;
  /** What sits to the left of the track: a doctor, or nothing for a single chair. */
  label?: ReactNode;
  items: TimelineItem[];
};

type Phase = "done" | "live" | "booked" | "missed";

const PHASE_OF: Record<string, Phase> = {
  completed: "done",
  checked_in: "live",
  in_consultation: "live",
  requested: "booked",
  confirmed: "booked",
  rescheduled: "booked",
  cancelled: "missed",
  no_show: "missed",
};

const PHASE_STYLE: Record<Phase, string> = {
  done: "bg-contrast-higher/[0.08] text-contrast-medium",
  live: "bg-primary text-white shadow-[0_0.0625rem_0.125rem_hsl(0_0%_0%/0.12)]",
  booked: "bg-primary/12 text-primary-darker shadow-[inset_0_0_0_0.0625rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.35)] dark:text-primary-lighter",
  missed: "bg-error/8 text-error-dark line-through decoration-error/50 dark:text-error-light",
};

const TIMELINE_LEGEND: { phase: Phase; label: string }[] = [
  { phase: "done", label: "Done" },
  { phase: "live", label: "In clinic" },
  { phase: "booked", label: "Booked" },
  { phase: "missed", label: "Cancelled or missed" },
];

const minutesOf = (d: Date) => d.getHours() * 60 + d.getMinutes();

/**
 * The day as a timeline: one track per chair, each appointment a block from its start
 * to its end, and a line at the current time. Blocks are coloured by how far along they
 * are (done, in clinic, booked, missed), always with the patient's name on them or in
 * their tooltip, so colour never carries the meaning alone.
 */
export function DayTimeline({ rows, now, empty }: { rows: TimelineRow[]; now: Date; empty: ReactNode }) {
  const reduce = useReducedMotion();
  const all = rows.flatMap((r) => r.items);
  if (all.length === 0) {
    return <div className="grid flex-1 place-items-center py-8 text-center text-sm text-contrast-medium">{empty}</div>;
  }

  // Working hours by default, stretched to fit early or late appointments.
  const first = Math.min(...all.map((i) => minutesOf(i.start)));
  const last = Math.max(...all.map((i) => Math.max(minutesOf(i.end), minutesOf(i.start) + 15)));
  const nowMin = minutesOf(now);
  let startHour = Math.floor(Math.min(first, nowMin) / 60);
  let endHour = Math.ceil(Math.max(last, nowMin) / 60);
  // At least a working day wide, so short days don't blow blocks up.
  while (endHour - startHour < 8) {
    if (startHour > 7) startHour -= 1;
    else if (endHour < 24) endHour += 1;
    else break;
  }
  const span = (endHour - startHour) * 60;
  const step = endHour - startHour > 12 ? 2 : 1;
  const hours = Array.from({ length: Math.floor((endHour - startHour) / step) + 1 }, (_, i) => startHour + i * step);
  const at = (minutes: number) => `${((minutes - startHour * 60) / span) * 100}%`;
  const showNow = nowMin >= startHour * 60 && nowMin <= endHour * 60;
  const labelled = rows.some((r) => r.label);

  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-1">
      <div className={cn("grid min-w-[40rem] gap-x-4", labelled ? "grid-cols-[12rem_minmax(0,1fr)]" : "grid-cols-1")}>
        {/* Hour ruler */}
        {labelled ? <span /> : null}
        <div className="relative mb-2 h-4">
          {/* The closing hour is left unlabelled so it never crowds the one before it. */}
          {hours.slice(0, -1).map((h) => (
            <span
              key={h}
              className="absolute -translate-x-1/2 text-2xs whitespace-nowrap text-contrast-medium tabular-nums first:translate-x-0"
              style={{ left: at(h * 60) }}
            >
              {format(new Date(2000, 0, 1, h), "h a")}
            </span>
          ))}
        </div>

        {rows.map((row, ri) => (
          <div key={row.id} className="contents">
            {labelled ? <div className="flex min-w-0 items-center py-1">{row.label}</div> : null}
            <div className="relative my-1 h-11 rounded-lg bg-contrast-higher/[0.035]">
              {hours.map((h) => (
                <span key={h} className="absolute inset-y-0 w-px bg-border" style={{ left: at(h * 60) }} aria-hidden />
              ))}
              <ul className="contents" aria-label={`Appointments, row ${ri + 1}`}>
                {row.items.map((item, i) => {
                  const phase = PHASE_OF[item.status] ?? "booked";
                  const from = minutesOf(item.start);
                  const to = Math.max(minutesOf(item.end), from + 10);
                  const tip = `${format(item.start, "h:mm a")}–${format(item.end, "h:mm a")} · ${item.title}${item.detail ? ` · ${item.detail}` : ""}`;
                  const block = cn(
                    "absolute inset-y-1 flex min-w-2 items-center overflow-hidden rounded-md px-2 text-left text-xs font-medium",
                    PHASE_STYLE[phase],
                  );
                  const style = { left: at(from), width: `calc(${at(to)} - ${at(from)} - 2px)` };
                  const content = <span className="truncate">{item.title}</span>;
                  return (
                    <motion.li
                      key={item.id}
                      className="contents"
                      initial={reduce ? false : { opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ duration: 0.4, delay: reduce ? 0 : i * 0.03, ease: [0.32, 0.72, 0, 1] }}
                    >
                      {item.onOpen ? (
                        <button
                          type="button"
                          title={tip}
                          aria-label={tip}
                          onClick={item.onOpen}
                          className={cn(block, FOCUS, "transition-[filter,transform] duration-150 hover:brightness-95 active:scale-[0.98] dark:hover:brightness-110")}
                          style={style}
                        >
                          {content}
                        </button>
                      ) : (
                        <span title={tip} className={block} style={style}>
                          {content}
                        </span>
                      )}
                    </motion.li>
                  );
                })}
              </ul>
              {showNow ? (
                <span className="pointer-events-none absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-error" style={{ left: at(nowMin) }} aria-hidden>
                  {ri === 0 ? <span className="absolute -top-1 left-1/2 size-2 -translate-x-1/2 rounded-full bg-error" /> : null}
                </span>
              ) : null}
            </div>
          </div>
        ))}
      </div>

      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
        {TIMELINE_LEGEND.map((l) => (
          <li key={l.phase} className="flex items-center gap-2 text-xs text-contrast-medium">
            <span className={cn("size-2.5 rounded-sm", PHASE_STYLE[l.phase])} aria-hidden />
            {l.label}
          </li>
        ))}
        {showNow ? (
          <li className="flex items-center gap-2 text-xs text-contrast-medium">
            <span className="h-2.5 w-0.5 rounded-full bg-error" aria-hidden />
            Now, {format(now, "h:mm a")}
          </li>
        ) : null}
      </ul>
    </div>
  );
}

// ---- Trend -----------------------------------------------------------------------------------

/** A figure for the last 30 days with its change against the 30 before. */
export function TrendFigure({
  label,
  value,
  metric,
  goodWhen,
}: {
  label: string;
  value: ReactNode;
  metric: Metric | undefined;
  goodWhen?: "up" | "down";
}) {
  return (
    <div className="min-w-0">
      <dt className="truncate text-xs text-contrast-medium">{label}</dt>
      <dd className="mt-1 flex flex-wrap items-baseline gap-x-2">
        <span className="text-lg leading-tight font-semibold tracking-tight tabular-nums text-contrast-higher">{value}</span>
        <Delta metric={metric} goodWhen={goodWhen} />
      </dd>
    </div>
  );
}

// ---- Needs attention ----------------------------------------------------------------------

export type Attention = {
  key: string;
  icon: LucideIcon | IconType;
  count: number;
  title: string;
  detail?: string;
  to: string;
  severity: "critical" | "warning" | "info";
};

const SEVERITY: Record<Attention["severity"], string> = {
  critical: "bg-error/10 text-error-dark dark:text-error-light",
  warning: "bg-warning/14 text-warning-darker dark:text-warning",
  info: "bg-primary/10 text-primary",
};

const RANK: Record<Attention["severity"], number> = { critical: 0, warning: 1, info: 2 };

/** Everything waiting on someone, most pressing first. Items with nothing in them are left out. */
export function AttentionList({ items, allClear }: { items: Attention[]; allClear: string }) {
  const open = items.filter((i) => i.count > 0).sort((a, b) => RANK[a.severity] - RANK[b.severity] || b.count - a.count);
  if (open.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 py-8 text-center">
        <span className="grid size-10 place-items-center rounded-xl bg-success/12 text-success-dark dark:text-success-light">
          <CircleCheck className="size-5" strokeWidth={1.8} />
        </span>
        <p className="text-sm font-medium text-contrast-higher">All clear</p>
        <p className="max-w-56 text-xs text-contrast-medium">{allClear}</p>
      </div>
    );
  }
  return (
    <ul className="-mx-2 flex flex-col">
      {open.map(({ key, icon: Icon, count, title, detail, to, severity }) => (
        <li key={key}>
          <Link
            to={to}
            className={cn(
              FOCUS,
              "group flex items-center gap-3 rounded-lg px-2 py-2 transition-colors duration-150 hover:bg-contrast-higher/[0.04] active:bg-contrast-higher/[0.08]",
            )}
          >
            <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg", SEVERITY[severity])} aria-hidden>
              <Icon className="size-4" strokeWidth={2} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-contrast-higher">{title}</span>
              {detail ? <span className="block truncate text-xs text-contrast-medium">{detail}</span> : null}
            </span>
            <span className="shrink-0 text-sm font-semibold tabular-nums text-contrast-higher">{count}</span>
            <ArrowRight
              className="size-3.5 shrink-0 text-contrast-low transition-transform duration-200 ease-apple group-hover:translate-x-0.5"
              aria-hidden
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}
