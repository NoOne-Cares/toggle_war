import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { format, isSameDay, isSameMonth } from "date-fns";

import { useDrag, type DragMove } from "@/features/appointments/hooks/use-drag";
import {
  TERMINAL_STATUSES,
  TYPE_LABELS,
  formatClock,
  toDateKey,
  type CalendarEvent,
} from "@/features/appointments/lib/appointments";
import { cn } from "@/utils/cn";

const MAX_CHIPS = 3;

interface MonthGridProps {
  days: Date[];
  /** Any day in the month on show; days outside it are dimmed. */
  month: Date;
  /** The current time in the clinic's timezone. */
  now: Date;
  events: CalendarEvent[];
  onSelect: (event: CalendarEvent) => void;
  /** A day (or its "+N more") was chosen: open it in the day view. */
  onDayClick: (day: Date) => void;
  /** A chip was dropped on another day; the time of day is kept. */
  onMove: (event: CalendarEvent, start: Date) => void;
}

interface Carried {
  event: CalendarEvent;
  left: number;
  top: number;
  width: number;
}

const dayKeyAt = (x: number, y: number) =>
  document
    .elementFromPoint(x, y)
    ?.closest<HTMLElement>("[data-day]")
    ?.dataset.day ?? null;

export function MonthGrid({
  days,
  month,
  now,
  events,
  onSelect,
  onDayClick,
  onMove,
}: MonthGridProps) {
  const [carried, setCarried] = useState<Carried | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);

  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const e of events) {
      const key = toDateKey(e.start);
      map.set(key, [...(map.get(key) ?? []), e]);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.start.getTime() - b.start.getTime());
    }
    return map;
  }, [events]);

  const rows = days.length / 7;

  const carry = (event: CalendarEvent, rect: DOMRect, move: DragMove) => {
    setCarried({
      event,
      left: rect.left + move.dx,
      top: rect.top + move.dy,
      width: rect.width,
    });
    setOverKey(dayKeyAt(move.clientX, move.clientY));
  };

  // The day a chip would land on, keeping its time of day.
  const landing = (event: CalendarEvent, key: string) => {
    const [y, m, d] = key.split("-").map(Number);
    return new Date(
      y,
      m - 1,
      d,
      event.start.getHours(),
      event.start.getMinutes(),
    );
  };

  const drop = (event: CalendarEvent, move: DragMove, cancelled: boolean) => {
    setCarried(null);
    setOverKey(null);
    const key = dayKeyAt(move.clientX, move.clientY);
    if (cancelled || !key || key === toDateKey(event.start)) return;
    onMove(event, landing(event, key));
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto overscroll-contain">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col max-sm:min-h-104 sm:min-w-160">
        <div className="grid shrink-0 grid-cols-7 shadow-[0_0.0625rem_0_var(--color-border)]">
          {days.slice(0, 7).map((d) => (
            <div
              key={d.getDay()}
              className="py-2 text-center text-2xs font-medium uppercase tracking-wide text-contrast-medium"
            >
              {format(d, "EEE")}
            </div>
          ))}
        </div>

        <div
          className="grid min-h-0 flex-1 grid-cols-7"
          style={{ gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}
        >
          {days.map((day) => {
            const key = toDateKey(day);
            const list = byDay.get(key) ?? [];
            const inMonth = isSameMonth(day, month);
            const today = isSameDay(day, now);
            const extra = list.length - MAX_CHIPS;
            const target = carried !== null && overKey === key;
            return (
              <div
                key={key}
                data-day={key}
                role="button"
                tabIndex={0}
                aria-label={`${format(day, "EEEE d MMMM")}, ${list.length} appointment${list.length === 1 ? "" : "s"}`}
                onClick={() => onDayClick(day)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onDayClick(day);
                  }
                }}
                className={cn(
                  "flex min-h-0 min-w-0 cursor-pointer flex-col gap-1 overflow-hidden border-t border-l border-border py-1 outline-none [&:nth-child(7n+1)]:border-l-0",
                  "transition-[background-color,box-shadow] duration-150 ease-apple hover:bg-contrast-higher/[0.03] focus-visible:bg-contrast-higher/[0.05]",
                  !inMonth && "bg-contrast-higher/[0.025]",
                  // The day a dragged chip will land on
                  target &&
                    "bg-primary/10 shadow-[inset_0_0_0_0.125rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.6)]",
                )}
              >
                <span
                  className={cn(
                    "mr-1 ml-auto grid size-6 shrink-0 place-items-center rounded-full text-xs font-medium tabular-nums",
                    today
                      ? "bg-primary text-white"
                      : inMonth
                        ? "text-contrast-higher"
                        : "text-contrast-low",
                  )}
                >
                  {format(day, "d")}
                </span>

                {/* Phones: too narrow for names, so colour dots stand in */}
                <div className="flex flex-wrap gap-1 px-0.5 sm:hidden">
                  {list.slice(0, 6).map((e) => (
                    <span
                      key={e.id}
                      aria-hidden
                      className={cn(
                        "size-1.5 rounded-full",
                        !inMonth && "opacity-60",
                      )}
                      style={{ backgroundColor: e.color }}
                    />
                  ))}
                </div>

                <div className="hidden min-h-0 flex-col gap-0.5 sm:flex">
                  {list.slice(0, MAX_CHIPS).map((e) => (
                    <MonthChip
                      key={e.id}
                      event={e}
                      inMonth={inMonth}
                      lifted={carried?.event.id === e.id}
                      onSelect={onSelect}
                      onCarry={carry}
                      onDrop={drop}
                    />
                  ))}
                  {extra > 0 ? (
                    <span className="px-1 text-2xs font-medium text-contrast-medium">
                      +{extra} more
                    </span>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {carried
        ? createPortal(
            <div
              aria-hidden
              className="pointer-events-none fixed z-[100] flex items-center gap-1 px-1 py-0.5 text-2xs leading-tight drop-shadow-xl"
              style={{
                left: carried.left,
                top: carried.top,
                width: carried.width,
                transform: "scale(1.04)",
                backgroundColor: `color-mix(in srgb, ${carried.event.color} 30%, var(--color-bg-light))`,
                boxShadow: `inset 0.1875rem 0 0 ${carried.event.color}`,
                paddingLeft: "0.5rem",
              }}
            >
              <span className="truncate font-semibold text-contrast-higher">
                {carried.event.patient}
              </span>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

interface MonthChipProps {
  event: CalendarEvent;
  inMonth: boolean;
  lifted: boolean;
  onSelect: (event: CalendarEvent) => void;
  onCarry: (event: CalendarEvent, rect: DOMRect, move: DragMove) => void;
  onDrop: (event: CalendarEvent, move: DragMove, cancelled: boolean) => void;
}

function MonthChip({
  event: e,
  inMonth,
  lifted,
  onSelect,
  onCarry,
  onDrop,
}: MonthChipProps) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  const closed = e.status === "cancelled" || e.status === "no_show";
  const movable = !TERMINAL_STATUSES.has(e.status);

  const drag = useDrag({
    enabled: movable,
    onStart: () => undefined,
    onMove: (move) => {
      if (rect) onCarry(e, rect, move);
    },
    onEnd: ({ cancelled, ...move }) => {
      setRect(null);
      onDrop(e, move, cancelled);
    },
  });

  return (
    <button
      type="button"
      title={`${e.patient} · ${TYPE_LABELS[e.appointmentType]}`}
      {...drag.bind}
      onPointerDown={(ev) => {
        // Where the chip sits, so its lifted copy starts exactly on top of it.
        setRect(ev.currentTarget.getBoundingClientRect());
        drag.bind.onPointerDown(ev);
      }}
      onClick={(ev) => {
        ev.stopPropagation();
        if (drag.consumeClick()) return;
        onSelect(e);
      }}
      className={cn(
        "flex min-w-0 items-center gap-1 px-1 py-0.5 text-left text-2xs leading-tight outline-none select-none",
        "transition-[filter,box-shadow,opacity] duration-150 hover:brightness-[0.97] focus-visible:shadow-[0_0_0_0.125rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.5)]",
        movable && "cursor-grab",
        closed && "opacity-55",
        !inMonth && "opacity-70",
        lifted && "opacity-30",
      )}
      style={{
        backgroundColor: `color-mix(in srgb, ${e.color} 22%, var(--color-bg-light))`,
        boxShadow: `inset 0.1875rem 0 0 ${e.color}`,
        paddingLeft: "0.5rem",
      }}
    >
      <span className="shrink-0 tabular-nums text-contrast-medium">
        {formatClock(e.start).replace(" ", "").toLowerCase()}
      </span>
      <span
        className={cn(
          "truncate font-medium text-contrast-higher",
          closed && "line-through",
        )}
      >
        {e.patient}
      </span>
    </button>
  );
}
