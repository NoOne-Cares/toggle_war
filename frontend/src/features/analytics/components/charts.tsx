import { useReducedMotion } from "framer-motion";
import { useId, useState, type ReactNode } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { EmptyNote } from "@/features/analytics/components/widgets";
import { cn } from "@/utils/cn";

// Charts follow one spec: hairline horizontal gridlines, no axis lines, columns
// capped at 24px with a 4px rounded cap, 2px lines over a 10% wash, and a hover
// tooltip on every mark. Series colours come from the --viz-* tokens.

export type Point = { label: string; title: string; [key: string]: string | number };

const AXIS_TICK = { fontSize: 11, fill: "var(--color-contrast-medium)" };

type TipEntry = { dataKey?: string | number; value?: number | string; color?: string; payload?: Point };

function ChartTip({
  active,
  payload,
  series,
}: {
  active?: boolean;
  payload?: TipEntry[];
  series: Series[];
}) {
  if (!active || !payload?.length) return null;
  const point = payload[0]?.payload;
  const rows = series
    .map((s) => ({ s, value: Number(point?.[s.key] ?? 0) }))
    .reverse(); // stacked charts read top-down, like the stack
  const total = rows.reduce((sum, r) => sum + r.value, 0);
  return (
    <div className="material-thick min-w-36 rounded-lg px-3 py-2 text-xs">
      <p className="mb-1.5 font-semibold text-contrast-higher">{point?.title}</p>
      <ul className="flex flex-col gap-1">
        {rows.map(({ s, value }) => (
          <li key={s.key} className="flex items-center gap-2">
            <span className="size-2 rounded-full" style={{ backgroundColor: s.color }} aria-hidden />
            <span className="text-contrast-medium">{s.label}</span>
            <span className="ml-auto pl-3 font-medium tabular-nums text-contrast-higher">{s.format(value)}</span>
          </li>
        ))}
        {rows.length > 1 ? (
          <li className="mt-0.5 flex items-center gap-2 border-t border-border pt-1">
            <span className="text-contrast-medium">Total</span>
            <span className="ml-auto font-semibold tabular-nums text-contrast-higher">{rows[0].s.format(total)}</span>
          </li>
        ) : null}
      </ul>
    </div>
  );
}

export type Series = {
  key: string;
  label: string;
  color: string;
  format: (value: number) => string;
};

function Legend({ series }: { series: Series[] }) {
  if (series.length < 2) return null;
  return (
    <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1">
      {series.map((s) => (
        <li key={s.key} className="flex items-center gap-1.5 text-xs text-contrast-medium">
          <span className="size-2 rounded-full" style={{ backgroundColor: s.color }} aria-hidden />
          {s.label}
        </li>
      ))}
    </ul>
  );
}

interface ChartProps {
  data: Point[];
  series: Series[];
  /** Short tick labels for the value axis. */
  tick: (value: number) => string;
  height?: number;
  className?: string;
  empty?: string;
}

const hasData = (data: Point[], series: Series[]) =>
  data.some((d) => series.some((s) => Number(d[s.key]) !== 0));

/** One measure over time, as a line over a soft wash. */
export function TrendArea({ data, series, tick, height = 220, className, empty = "No activity in this range." }: ChartProps) {
  const reduced = useReducedMotion();
  const id = useId().replace(/:/g, "");
  if (!hasData(data, series)) return <EmptyNote className={cn("grid place-items-center", className)}>{empty}</EmptyNote>;
  const s = series[0];
  return (
    <div className={className} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={`wash-${id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity={0.16} />
              <stop offset="100%" stopColor={s.color} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--viz-grid)" />
          <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} minTickGap={16} tickMargin={8} />
          <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={52} tickFormatter={tick} />
          <Tooltip
            cursor={{ stroke: "var(--viz-axis)", strokeWidth: 1 }}
            content={<ChartTip series={series} />}
          />
          <Area
            type="monotone"
            dataKey={s.key}
            stroke={s.color}
            strokeWidth={2}
            fill={`url(#wash-${id})`}
            activeDot={{ r: 4.5, strokeWidth: 2, stroke: "var(--viz-surface)", fill: s.color }}
            isAnimationActive={!reduced}
            animationDuration={700}
            animationEasing="ease-out"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Counts or sums per bucket as columns; several series stack with a surface gap between them. */
export function Columns({ data, series, tick, height = 220, className, empty = "No activity in this range." }: ChartProps) {
  const reduced = useReducedMotion();
  if (!hasData(data, series)) return <EmptyNote className={cn("grid place-items-center", className)}>{empty}</EmptyNote>;
  const stacked = series.length > 1;
  return (
    <div className={className}>
      <Legend series={series} />
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barCategoryGap="22%">
            <CartesianGrid vertical={false} stroke="var(--viz-grid)" />
            <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} minTickGap={12} tickMargin={8} />
            <YAxis
              tick={AXIS_TICK}
              tickLine={false}
              axisLine={false}
              width={52}
              tickFormatter={tick}
              allowDecimals={false}
            />
            <Tooltip cursor={{ fill: "var(--viz-track)", opacity: 0.6 }} content={<ChartTip series={series} />} />
            {series.map((s, i) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                stackId={stacked ? "stack" : undefined}
                fill={s.color}
                maxBarSize={24}
                radius={i === series.length - 1 ? [4, 4, 0, 0] : 0}
                stroke={stacked ? "var(--viz-surface)" : undefined}
                strokeWidth={stacked ? 1 : 0}
                isAnimationActive={!reduced}
                animationDuration={600}
                animationEasing="ease-out"
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const STEPS = ["var(--viz-seq-100)", "var(--viz-seq-250)", "var(--viz-seq-350)", "var(--viz-seq-450)", "var(--viz-seq-550)", "var(--viz-seq-650)"];

const hourLabel = (h: number) => `${h % 12 || 12}${h < 12 ? "a" : "p"}`;
const hourRange = (h: number) => `${hourLabel(h)}m – ${hourLabel((h + 1) % 24)}m`;

/**
 * When the clinic is busiest: weekday × hour, darker for more appointments. The cell
 * under the pointer is read out in a line below, so no value depends on colour alone.
 */
export function Heatmap({
  cells,
  openingTime,
  closingTime,
}: {
  cells: { dayOfWeek: number; hour: number; count: number }[];
  openingTime?: string;
  closingTime?: string;
}) {
  const [hover, setHover] = useState<{ day: number; hour: number; count: number } | null>(null);
  const counts = new Map(cells.map((c) => [`${c.dayOfWeek}-${c.hour}`, Number(c.count)]));
  const max = Math.max(0, ...cells.map((c) => Number(c.count)));
  if (max === 0) return <EmptyNote>No appointments in this range.</EmptyNote>;

  const open = openingTime ? Number(openingTime.slice(0, 2)) : 24;
  const close = closingTime ? Math.ceil(Number(closingTime.slice(0, 2)) + Number(closingTime.slice(3, 5)) / 60) : 0;
  const booked = cells.filter((c) => c.count > 0).map((c) => c.hour);
  const first = Math.min(open, ...booked);
  const last = Math.max(close - 1, ...booked);
  const hours = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const busiest = [...cells].sort((a, b) => b.count - a.count)[0];

  const step = (n: number) => (n === 0 ? "var(--viz-track)" : STEPS[Math.min(STEPS.length - 1, Math.floor((n / max) * (STEPS.length - 1e-9)))]);

  let readout: ReactNode = (
    <>
      Busiest: <span className="font-medium text-contrast-higher">{WEEKDAYS[busiest.dayOfWeek - 1]} {hourRange(busiest.hour)}</span>{" "}
      · {busiest.count} appointments
    </>
  );
  if (hover) {
    readout = (
      <>
        <span className="font-medium text-contrast-higher">{WEEKDAYS[hover.day - 1]} {hourRange(hover.hour)}</span> ·{" "}
        {hover.count} {hover.count === 1 ? "appointment" : "appointments"}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto pb-1">
        <div
          className="grid min-w-[30rem] gap-0.5"
          style={{ gridTemplateColumns: `2.25rem repeat(${hours.length}, minmax(0, 1fr))` }}
          onPointerLeave={() => setHover(null)}
        >
          {WEEKDAYS.map((day, d) => (
            <div key={day} className="contents">
              <span className="pr-2 text-right text-2xs leading-6 text-contrast-medium">{day}</span>
              {hours.map((h) => {
                const n = counts.get(`${d + 1}-${h}`) ?? 0;
                const active = hover?.day === d + 1 && hover.hour === h;
                return (
                  <span
                    key={h}
                    className={cn(
                      "h-6 rounded-[0.25rem] transition-shadow duration-100",
                      active && "shadow-[0_0_0_0.125rem_var(--color-contrast-higher)]",
                    )}
                    style={{ backgroundColor: step(n) }}
                    onPointerEnter={() => setHover({ day: d + 1, hour: h, count: n })}
                    aria-label={`${day} ${hourRange(h)}: ${n}`}
                  />
                );
              })}
            </div>
          ))}
          <span />
          {hours.map((h) => (
            <span key={h} className="pt-1 text-center text-2xs text-contrast-medium">
              {h % 2 === first % 2 ? hourLabel(h) : ""}
            </span>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-contrast-medium" aria-live="polite">{readout}</p>
        <div className="flex items-center gap-1.5 text-2xs text-contrast-medium">
          Fewer
          {STEPS.map((c) => (
            <span key={c} className="size-3 rounded-[0.1875rem]" style={{ backgroundColor: c }} aria-hidden />
          ))}
          More
        </div>
      </div>
    </div>
  );
}
