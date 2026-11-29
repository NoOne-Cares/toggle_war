import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  addDays,
  differenceInMinutes,
  format,
  isSameDay,
  startOfDay,
} from "date-fns";
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from "framer-motion";

import { useDrag, type DragMove } from "@/features/appointments/hooks/use-drag";
import {
  PX_PER_MIN,
  STATUS_META,
  TERMINAL_STATUSES,
  TYPE_LABELS,
  appointmentMinutes,
  formatClock,
  formatDuration,
  placeEvents,
  toDateKey,
  type CalendarEvent,
} from "@/features/appointments/lib/appointments";
import { cn } from "@/utils/cn";

// The grid has two sizes: the default, and "fit", which scales the clinic day to
// exactly fill the screen. The Fit button switches between them.
const MIN_ZOOM = 0.3;
const MAX_ZOOM = 3.2;
const FIT_KEY = "predent.calendar-fit";

function loadFitted() {
  try {
    return localStorage.getItem(FIT_KEY) === "1";
  } catch {
    return false; // storage unavailable: use the default size
  }
}

const SNAP_MINUTES = 15;
const HEADER_FALLBACK_PX = 44;

const hourLabel = (hour: number) => format(new Date(2000, 0, 1, hour), "h a");
const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));
const dateAt = (day: Date, minutes: number) =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minutes);

/** A dentist, as a column of the Day view. */
export interface GridDoctor {
  id: string;
  name: string;
  department?: string | null;
  color: string;
}

type Segment = NonNullable<ReturnType<typeof segmentFor>>;

interface Column {
  key: string;
  day: Date;
  doctor?: GridDoctor;
  /** The first column of its day: the one that gets the day's stronger divider. */
  first: boolean;
  segments: Segment[];
}

// One column of the grid: a whole day, or one dentist on a day.
interface Lane {
  day: Date;
  doctor?: GridDoctor;
}

interface TimeGridProps {
  days: Date[];
  /**
   * When given for a single day, the grid has one equal column per dentist, headed
   * by their name, instead of one column for the day.
   */
  doctors?: GridDoctor[];
  events: CalendarEvent[];
  /** The current time in the clinic's timezone. */
  now: Date;
  /** Clinic hours, in minutes from midnight. The grid grows to fit anything booked outside them. */
  openMinutes: number;
  closeMinutes: number;
  onSelect: (event: CalendarEvent) => void;
  /** An empty stretch was clicked; `minutes` is snapped to 15. In the Day view it also says which dentist's column. */
  onSlot: (day: Date, minutes: number, doctorId?: string) => void;
  /** A week header was clicked. */
  onDayClick?: (day: Date) => void;
  /** An appointment was dragged to a new day and/or time (and, in the Day view, another dentist's column). */
  onMove: (event: CalendarEvent, start: Date, doctorId?: string) => void;
  /** An appointment's bottom edge was dragged to a new length. */
  onResize: (event: CalendarEvent, minutes: number) => void;
}

// One day's part of an event. An event that runs past midnight is cut to each day it touches.
function segmentFor(event: CalendarEvent, day: Date) {
  const dayStart = startOfDay(day);
  const dayEnd = addDays(dayStart, 1);
  if (event.start >= dayEnd || event.end <= dayStart) return null;
  const from = event.start > dayStart ? event.start : dayStart;
  const to = event.end < dayEnd ? event.end : dayEnd;
  return {
    event,
    startMin: differenceInMinutes(from, dayStart),
    endMin: differenceInMinutes(to, dayStart),
    whole: from === event.start && to === event.end,
  };
}

// What the drop outline says: the time, plus the day (Week) and the dentist if they change.
function laneLabel(lanes: Lane[], col: number, from: number, startMin: number) {
  const lane = lanes[col];
  const multiDay = lanes.some(
    (l) => l.day.getTime() !== lanes[0].day.getTime(),
  );
  const time = format(
    dateAt(lane.day, startMin),
    multiDay ? "EEE h:mm a" : "h:mm a",
  );
  const dentistChanged =
    lane.doctor && lane.doctor.id && lane.doctor.id !== lanes[from].doctor?.id;
  return dentistChanged ? time + " · " + lane.doctor?.name : time;
}

interface Preview {
  col: number;
  top: number;
  height: number;
  label: string;
}

interface Geometry {
  rect: DOMRect;
  scroller: HTMLElement;
  count: number;
  startMin: number;
  endMin: number;
  /** Clinic hours, in minutes from midnight. */
  openMin: number;
  closeMin: number;
}

export function TimeGrid({
  days,
  doctors,
  events,
  now,
  openMinutes,
  closeMinutes,
  onSelect,
  onSlot,
  onDayClick,
  onMove,
  onResize,
}: TimeGridProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const columnsRef = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<Preview | null>(null);

  const byDoctor = Boolean(doctors?.length);

  // Every day has one column per dentist (Day: just the one day). With no dentists
  // to show, a day is a single column.
  const columns = useMemo((): Column[] => {
    const segmentsFor = (day: Date) =>
      events
        .map((e) => segmentFor(e, day))
        .filter((s): s is Segment => s !== null);

    if (byDoctor && doctors) {
      const known = new Set(doctors.map((d) => d.id));
      const perDay = days.map((day) => ({ day, all: segmentsFor(day) }));
      // Anything booked with a dentist who isn't in the list still shows up, in a shared "Other" column.
      const hasOthers = perDay.some((p) =>
        p.all.some((s) => !known.has(s.event.doctorId)),
      );
      const lanesFor: GridDoctor[] = hasOthers
        ? [...doctors, { id: "", name: "Other", color: "#8E8E93" }]
        : doctors;
      return perDay.flatMap(({ day, all }) =>
        lanesFor.map((doctor, i) => ({
          key: toDateKey(day) + "-" + (doctor.id || "other"),
          day,
          doctor,
          first: i === 0,
          segments: doctor.id
            ? all.filter((s) => s.event.doctorId === doctor.id)
            : all.filter((s) => !known.has(s.event.doctorId)),
        })),
      );
    }
    return days.map((day) => ({
      key: toDateKey(day),
      day,
      first: true,
      segments: segmentsFor(day),
    }));
  }, [days, doctors, events, byDoctor]);

  const lanes: Lane[] = columns.map((c) => ({ day: c.day, doctor: c.doctor }));

  // Clinic hours, widened to whole hours that also cover every appointment.
  let startMin = Math.floor(openMinutes / 60) * 60;
  let endMin = Math.ceil(closeMinutes / 60) * 60;
  for (const { segments } of columns) {
    for (const s of segments) {
      startMin = Math.min(startMin, Math.floor(s.startMin / 60) * 60);
      endMin = Math.max(endMin, Math.ceil(s.endMin / 60) * 60);
    }
  }
  const hours = Array.from(
    { length: (endMin - startMin) / 60 },
    (_, i) => startMin / 60 + i,
  );
  // ---- Fit ---------------------------------------------------------------
  const [fitted, setFitted] = useState(loadFitted);
  const [viewport, setViewport] = useState({
    height: 0,
    header: HEADER_FALLBACK_PX,
  });
  // The scale at which the whole clinic day exactly fills the visible height.
  const fit =
    viewport.height > 0
      ? clamp(
          (viewport.height - viewport.header) / (endMin - startMin),
          MIN_ZOOM,
          MAX_ZOOM,
        )
      : PX_PER_MIN;
  const pxPerMin = fitted ? fit : PX_PER_MIN;
  const hourPx = 60 * pxPerMin;

  const pxRef = useRef(pxPerMin);
  useEffect(() => {
    pxRef.current = pxPerMin;
  });

  // Size the fit to the scroll area, and keep it right as the window changes.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() =>
      setViewport({
        height: el.clientHeight,
        header:
          el.querySelector<HTMLElement>("[data-grid-header]")?.offsetHeight ??
          HEADER_FALLBACK_PX,
      }),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [byDoctor]);

  useEffect(() => {
    try {
      localStorage.setItem(FIT_KEY, fitted ? "1" : "0");
    } catch {
      /* storage unavailable */
    }
  }, [fitted]);

  // Switch sizes around the middle of what is on screen, so the time you are looking at stays put.
  const previousPx = useRef(pxPerMin);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const before = previousPx.current;
    previousPx.current = pxPerMin;
    if (!el || before === pxPerMin) return;
    const half = (el.clientHeight - viewport.header) / 2;
    const centre = (el.scrollTop + half) / before;
    el.scrollTop = centre * pxPerMin - half;
  }, [pxPerMin, viewport.header]);

  const totalHeight = (endMin - startMin) * pxPerMin;

  const nowMin = now.getHours() * 60 + now.getMinutes();
  const hasToday = days.some((d) => isSameDay(d, now));
  const daysKey = days.map(toDateKey).join();

  // Land on what matters: the current time today, otherwise the start of the clinic day.
  const nowMinRef = useRef(nowMin);
  useEffect(() => {
    nowMinRef.current = nowMin;
  });
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const target = hasToday ? nowMinRef.current : openMinutes;
    el.scrollTop = Math.max(0, (target - startMin) * pxRef.current - 96);
  }, [hasToday, daysKey, startMin, openMinutes]);

  const template = {
    gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))`,
  };
  const showNow = hasToday && nowMin >= startMin && nowMin <= endMin;
  const multi = days.length > 1;
  const wide = columns.length > 1;
  // The day names sit above the dentists in the Week view, and stand alone when there are none.
  const showDayRow = !byDoctor || multi;

  const geometry = (): Geometry => ({
    rect: (columnsRef.current as HTMLDivElement).getBoundingClientRect(),
    scroller: scrollRef.current as HTMLDivElement,
    count: columns.length,
    startMin,
    endMin,
    openMin: openMinutes,
    closeMin: closeMinutes,
  });

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-auto overscroll-contain"
      >
        <div
          // Equal columns never get too narrow to read: past this, the grid scrolls sideways.
          style={
            wide
              ? {
                  minWidth: `calc(3.5rem + ${columns.length} * ${byDoctor && !multi ? 10 : 6.5}rem)`,
                }
              : undefined
          }
        >
          {/* Headers: the day(s), then the dentists under them */}
          <div
            data-grid-header
            className="sticky top-0 z-30 flex bg-bg-light/90 shadow-[0_0.0625rem_0_var(--color-border)] backdrop-blur-xl dark:bg-bg-light/85"
          >
            <div className="sticky left-0 z-10 w-14 shrink-0 bg-bg-light/90 dark:bg-bg-light/85" />
            <div className="min-w-0 flex-1">
              {showDayRow ? (
                <div
                  className="grid"
                  style={{
                    gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
                  }}
                >
                  {days.map((day) => {
                    const today = isSameDay(day, now);
                    const Tag = onDayClick && multi ? "button" : "div";
                    return (
                      <Tag
                        key={toDateKey(day)}
                        type={Tag === "button" ? "button" : undefined}
                        onClick={
                          Tag === "button" ? () => onDayClick?.(day) : undefined
                        }
                        className={cn(
                          "flex items-center justify-center gap-2 border-l border-border px-1 py-2 text-center outline-none",
                          Tag === "button" &&
                            "transition-colors duration-150 hover:bg-contrast-higher/4 focus-visible:bg-contrast-higher/6",
                        )}
                      >
                        <span
                          className={cn(
                            "text-2xs font-medium uppercase tracking-wide",
                            today ? "text-primary" : "text-contrast-medium",
                          )}
                        >
                          {format(day, "EEE")}
                        </span>
                        <span
                          className={cn(
                            "grid size-7 place-items-center rounded-full text-sm font-semibold tabular-nums",
                            today
                              ? "bg-primary text-white"
                              : "text-contrast-higher",
                          )}
                        >
                          {format(day, "d")}
                        </span>
                      </Tag>
                    );
                  })}
                </div>
              ) : null}

              {byDoctor ? (
                <div
                  className={cn(
                    "grid",
                    showDayRow && "border-t border-border/60",
                  )}
                  style={template}
                >
                  {columns.map(({ key, doctor, first }) =>
                    multi ? (
                      // Week: a compact name under each day, one per dentist
                      <div
                        key={key}
                        title={doctor?.name}
                        className={cn(
                          "flex h-8 min-w-0 items-center justify-center gap-1.5 border-l px-1.5",
                          first ? "border-border" : "border-border/40",
                        )}
                      >
                        <span
                          aria-hidden
                          className="size-2 shrink-0 rounded-full"
                          style={{ backgroundColor: doctor?.color }}
                        />
                        <span className="truncate text-xs font-medium text-contrast-higher">
                          {doctor?.name}
                        </span>
                      </div>
                    ) : (
                      // Day: the name, with the department under it
                      <div
                        key={key}
                        className="flex h-12 min-w-0 flex-col items-center justify-center gap-px border-l border-border px-2 text-center"
                      >
                        <span className="flex max-w-full items-center gap-2 text-sm font-semibold tracking-[-0.011em] text-contrast-higher">
                          <span
                            aria-hidden
                            className="size-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: doctor?.color }}
                          />
                          <span className="truncate">{doctor?.name}</span>
                        </span>
                        {/* Always one line, so every header is the same height */}
                        <span className="max-w-full truncate text-2xs leading-4 text-contrast-medium">
                          {doctor?.department || "\u00A0"}
                        </span>
                      </div>
                    ),
                  )}
                </div>
              ) : null}
            </div>
          </div>

          {/* Hours + day columns */}
          <div className="flex" style={{ height: totalHeight }}>
            <div className="sticky left-0 z-20 w-14 shrink-0 bg-bg-light">
              {hours.map((hour, i) => (
                <div key={hour} className="relative" style={{ height: hourPx }}>
                  {i > 0 ? (
                    <span className="absolute -top-2 right-2 text-2xs tabular-nums text-contrast-medium">
                      {hourLabel(hour)}
                    </span>
                  ) : null}
                </div>
              ))}
              {showNow ? (
                <span
                  className="absolute right-1 z-10 -translate-y-1/2 rounded-sm bg-error px-1 text-2xs font-semibold tabular-nums text-white"
                  style={{ top: (nowMin - startMin) * pxPerMin }}
                >
                  {format(now, "h:mm")}
                </span>
              ) : null}
            </div>

            <div ref={columnsRef} className="grid flex-1" style={template}>
              {columns.map(({ key, day, doctor, first, segments }, index) => {
                const today = isSameDay(day, now);
                const placed = placeEvents(segments);
                return (
                  <div
                    key={key}
                    className={cn(
                      "relative cursor-cell border-l",
                      first ? "border-border" : "border-border/40",
                      today && "bg-primary/[0.03]",
                    )}
                    style={{
                      backgroundImage:
                        "linear-gradient(var(--color-border) 1px, transparent 1px), linear-gradient(color-mix(in srgb, var(--color-border) 45%, transparent) 1px, transparent 1px)",
                      backgroundSize: `100% ${hourPx}px, 100% ${hourPx / 2}px`,
                    }}
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const raw = startMin + (e.clientY - rect.top) / pxPerMin;
                      onSlot(
                        day,
                        Math.floor(raw / SNAP_MINUTES) * SNAP_MINUTES,
                        doctor?.id || undefined,
                      );
                    }}
                  >
                    {/* Outside clinic hours */}
                    {openMinutes > startMin ? (
                      <div
                        aria-hidden
                        className="pointer-events-none absolute inset-x-0 top-0 bg-contrast-higher/[0.035]"
                        style={{ height: (openMinutes - startMin) * pxPerMin }}
                      />
                    ) : null}
                    {closeMinutes < endMin ? (
                      <div
                        aria-hidden
                        className="pointer-events-none absolute inset-x-0 bottom-0 bg-contrast-higher/[0.035]"
                        style={{ height: (endMin - closeMinutes) * pxPerMin }}
                      />
                    ) : null}

                    {/* Where a dragged appointment will land */}
                    {preview && preview.col === index ? (
                      <div
                        aria-hidden
                        className="pointer-events-none absolute inset-x-0 z-1 border-2 border-dashed border-primary/70 bg-primary/10"
                        style={{ top: preview.top, height: preview.height }}
                      >
                        <span className="absolute -top-px -left-px bg-primary px-1 text-2xs leading-tight font-semibold tabular-nums text-white">
                          {preview.label}
                        </span>
                      </div>
                    ) : null}

                    {placed.map(
                      ({ event, startMin: s, endMin: e, col, cols, whole }) => (
                        <EventBlock
                          pxPerMin={pxPerMin}
                          key={`${event.id}-${key}`}
                          event={event}
                          dayIndex={index}
                          lanes={lanes}
                          segStart={s}
                          segEnd={e}
                          top={(s - startMin) * pxPerMin}
                          height={(e - s) * pxPerMin}
                          col={col}
                          cols={cols}
                          // Only an appointment that sits inside one day can be moved or stretched,
                          // and only while the API would still accept a change.
                          movable={
                            whole && !TERMINAL_STATUSES.has(event.status)
                          }
                          geometry={geometry}
                          setPreview={setPreview}
                          onSelect={onSelect}
                          onMove={onMove}
                          onResize={onResize}
                        />
                      ),
                    )}

                    {today && showNow ? (
                      <div
                        aria-hidden
                        className="pointer-events-none absolute inset-x-0 z-10 flex items-center"
                        style={{ top: (nowMin - startMin) * pxPerMin }}
                      >
                        <span className="-ml-1 size-2 -translate-y-px rounded-full bg-error" />
                        <span className="h-0.5 flex-1 -translate-y-px bg-error" />
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <button
        type="button"
        aria-pressed={fitted}
        title={
          fitted ? "Back to the default size" : "Fit the whole day on screen"
        }
        onClick={() => setFitted((v) => !v)}
        className={cn(
          "material-thick absolute right-5 bottom-4 z-40 h-8 rounded-lg px-3.5 text-xs font-medium outline-none",
          "transition-[background-color,color,transform] duration-150 ease-apple active:scale-95",
          "focus-visible:shadow-[0_0_0_0.1875rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.4)]",
          fitted
            ? "text-primary-dark dark:text-primary"
            : "text-contrast-higher hover:bg-contrast-higher/[0.06]",
        )}
      >
        Fit
      </button>
    </div>
  );
}

interface EventBlockProps {
  pxPerMin: number;
  event: CalendarEvent;
  dayIndex: number;
  lanes: Lane[];
  segStart: number;
  segEnd: number;
  top: number;
  height: number;
  col: number;
  cols: number;
  movable: boolean;
  geometry: () => Geometry;
  setPreview: (preview: Preview | null) => void;
  onSelect: (event: CalendarEvent) => void;
  onMove: (event: CalendarEvent, start: Date, doctorId?: string) => void;
  onResize: (event: CalendarEvent, minutes: number) => void;
}

// The block covers exactly the appointment's own start and end: its height is
// the returned duration, not an assumed length. The dentist's colour fills all of it.
//
// Dragging moves it 1:1 with the pointer; the dashed outline shows the 15-minute
// slot it will land in, and on release it settles there on a spring that
// inherits the pointer's velocity. Nothing is saved until it has settled.
function EventBlock({
  pxPerMin,
  event,
  dayIndex,
  lanes,
  segStart,
  segEnd,
  top,
  height,
  col,
  cols,
  movable,
  geometry,
  setPreview,
  onSelect,
  onMove,
  onResize,
}: EventBlockProps) {
  const { color, status } = event;
  const StatusIcon = STATUS_META[status].icon;
  const closed = status === "cancelled" || status === "no_show";
  const done = status === "completed";
  const start = formatClock(event.start);
  const duration = segEnd - segStart;
  // A hairline gap above and below keeps neighbouring appointments visibly apart.
  const baseHeight = Math.max(height - 2, 4);
  // Every block lays out the same way, just with more or fewer lines: the name
  // always sits at the same offset, so blocks of different lengths line up.
  const tiny = baseHeight < 24;
  const short = baseHeight < 44;
  // A name that doesn't fit on one line continues on a second (or third) when the
  // block is tall enough, instead of being cut off.
  const lineHeight = tiny ? 14 : 16;
  const otherLines = (short ? 0 : 16) + (baseHeight >= 68 ? 16 : 0);
  const nameLines = tiny
    ? 1
    : Math.max(1, Math.floor((baseHeight - 6 - otherLines) / lineHeight));
  const nameStyle =
    nameLines > 1
      ? ({
          display: "-webkit-box",
          WebkitLineClamp: nameLines,
          WebkitBoxOrient: "vertical",
          overflow: "hidden",
        } as const)
      : undefined;
  const reduced = useReducedMotion();

  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const extraHeight = useMotionValue(0);
  const liveHeight = useTransform(() => baseHeight + extraHeight.get());

  // A change that really moved or resized the block (or a rollback) is now
  // laid out for real, so the temporary offsets go back to zero in the same frame.
  useLayoutEffect(() => {
    x.set(0);
    y.set(0);
    extraHeight.set(0);
  }, [top, height, col, cols, x, y, extraHeight]);

  const spring = (velocity: number) =>
    reduced
      ? ({ duration: 0 } as const)
      : ({ type: "spring", bounce: 0, duration: 0.3, velocity } as const);

  // ---- Move -----------------------------------------------------------
  const scroll0 = useRef(0);
  const landing = useRef<{ col: number; startMin: number } | null>(null);
  const lastMove = useRef<DragMove | null>(null);
  const auto = useRef({ raf: 0, speed: 0 });
  const updateRef = useRef<(m: DragMove) => void>(() => {});

  const stopAuto = () => {
    cancelAnimationFrame(auto.current.raf);
    auto.current = { raf: 0, speed: 0 };
  };

  // Near the top or bottom edge, the grid scrolls so a long way can be covered in one drag.
  const startAuto = (g: Geometry, clientY: number) => {
    const r = g.scroller.getBoundingClientRect();
    const header =
      g.scroller.querySelector<HTMLElement>("[data-grid-header]")
        ?.offsetHeight ?? HEADER_FALLBACK_PX;
    const upper = r.top + header + 36;
    const lower = r.bottom - 36;
    const speed =
      clientY < upper
        ? -clamp((upper - clientY) / 3, 0, 18)
        : clientY > lower
          ? clamp((clientY - lower) / 3, 0, 18)
          : 0;
    auto.current.speed = speed;
    if (!speed || auto.current.raf) return;
    const step = () => {
      auto.current.raf = 0;
      if (!auto.current.speed) return;
      g.scroller.scrollTop += auto.current.speed;
      if (lastMove.current) updateRef.current(lastMove.current);
      auto.current.raf = requestAnimationFrame(step);
    };
    auto.current.raf = requestAnimationFrame(step);
  };

  const handleMove = (move: DragMove) => {
    lastMove.current = move;
    const g = geometry();
    const colWidth = g.rect.width / g.count;
    const dyEff = move.dy + (g.scroller.scrollTop - scroll0.current);
    const nextCol = clamp(
      Math.floor((move.clientX - g.rect.left) / colWidth),
      0,
      g.count - 1,
    );
    // Inside clinic hours (unless the appointment is too long to fit them).
    const fits = g.closeMin - duration >= g.openMin;
    const lo = fits ? g.openMin : g.startMin;
    const hi = fits ? g.closeMin - duration : g.endMin - duration;
    const nextStart = clamp(
      Math.round((segStart + dyEff / pxPerMin) / SNAP_MINUTES) * SNAP_MINUTES,
      lo,
      hi,
    );
    landing.current = { col: nextCol, startMin: nextStart };

    x.set(move.dx);
    y.set(dyEff);
    setPreview({
      col: nextCol,
      top: (nextStart - g.startMin) * pxPerMin,
      height: baseHeight,
      label: laneLabel(lanes, nextCol, dayIndex, nextStart),
    });
    startAuto(g, move.clientY);
  };

  const mover = useDrag({
    enabled: movable,
    onStart: () => {
      scroll0.current = geometry().scroller.scrollTop;
      landing.current = null;
    },
    onMove: handleMove,
    onEnd: ({ vx, vy, cancelled }) => {
      stopAuto();
      setPreview(null);
      const g = geometry();
      const target = landing.current;
      const colWidth = g.rect.width / g.count;
      const unchanged =
        !target || (target.col === dayIndex && target.startMin === segStart);
      if (cancelled || unchanged) {
        animate(x, 0, spring(vx));
        animate(y, 0, spring(vy));
        return;
      }
      const settled = animate(
        x,
        (target.col - dayIndex) * colWidth,
        spring(vx),
      );
      animate(y, (target.startMin - segStart) * pxPerMin, spring(vy));
      settled.then(() =>
        onMove(
          event,
          dateAt(lanes[target.col].day, target.startMin),
          lanes[target.col].doctor?.id || undefined,
        ),
      );
    },
  });
  useEffect(() => {
    updateRef.current = mover.update;
  });

  // ---- Resize ---------------------------------------------------------
  const resizeTo = useRef(duration);
  const resizer = useDrag({
    enabled: movable,
    onStart: () => {
      scroll0.current = geometry().scroller.scrollTop;
      resizeTo.current = duration;
    },
    onMove: (move) => {
      const g = geometry();
      const dyEff = move.dy + (g.scroller.scrollTop - scroll0.current);
      // It can be stretched to closing time, or as far as it already reaches.
      const latest = Math.max(g.closeMin, segEnd);
      const minutes = clamp(
        Math.round((duration + dyEff / pxPerMin) / SNAP_MINUTES) * SNAP_MINUTES,
        SNAP_MINUTES,
        latest - segStart,
      );
      resizeTo.current = minutes;
      extraHeight.set(
        clamp(
          dyEff,
          SNAP_MINUTES * pxPerMin - baseHeight,
          (latest - segEnd) * pxPerMin,
        ),
      );
      setPreview({
        col: dayIndex,
        top,
        height: minutes * pxPerMin - 1,
        label: formatDuration(minutes),
      });
      startAuto(g, move.clientY);
    },
    onEnd: ({ vy, cancelled }) => {
      stopAuto();
      setPreview(null);
      const minutes = resizeTo.current;
      if (cancelled || minutes === duration) {
        animate(extraHeight, 0, spring(vy));
        return;
      }
      animate(extraHeight, (minutes - duration) * pxPerMin, spring(vy)).then(
        () => onResize(event, minutes),
      );
    },
  });
  useEffect(() => {
    if (resizer.dragging) updateRef.current = resizer.update;
    else updateRef.current = mover.update;
  });

  const dragging = mover.dragging || resizer.dragging;

  return (
    <motion.div
      role="button"
      tabIndex={0}
      aria-label={`${event.patient}, ${TYPE_LABELS[event.appointmentType]} with ${event.doctor}, ${STATUS_META[status].label}, ${format(event.start, "EEEE d MMMM")} at ${start}, ${formatDuration(appointmentMinutes(event))}`}
      onClick={(e) => {
        e.stopPropagation();
        if (mover.consumeClick() || resizer.consumeClick()) return;
        onSelect(event);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(event);
        }
      }}
      {...mover.bind}
      animate={{ scale: dragging ? 1.02 : 1 }}
      transition={{ type: "spring", bounce: 0, duration: 0.25 }}
      className={cn(
        "@container absolute z-1 overflow-hidden pr-1.5 pl-2.5 text-left outline-none select-none",
        "hover:brightness-[0.97] active:brightness-95 dark:hover:brightness-110",
        "focus-visible:z-20 focus-visible:shadow-[0_0_0_0.1875rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.5)]",
        tiny ? "pt-px" : "pt-1",
        (closed || done) && "opacity-60",
        movable && "cursor-grab",
        dragging && "z-50 cursor-grabbing opacity-95 drop-shadow-xl",
      )}
      style={{
        top: top + 1,
        x,
        y,
        height: liveHeight,
        left: `${(col / cols) * 100}%`,
        width: `${100 / cols}%`,
        backgroundColor: `color-mix(in srgb, ${color} 20%, var(--color-bg-light))`,
        // The dentist's colour as a bar down the whole left edge, plus a faint ring of it.
        boxShadow: `inset 0.1875rem 0 0 ${color}, inset 0 0 0 0.0625rem color-mix(in srgb, ${color} 28%, transparent)`,
      }}
    >
      <span className="pointer-events-none block">
        <span className="flex items-start gap-1.5">
          <span
            className={cn(
              "min-w-0 flex-1 font-semibold text-contrast-higher",
              tiny ? "text-2xs leading-3.5" : "text-xs leading-4",
              closed && "line-through",
              nameLines === 1 && "truncate",
            )}
            style={nameStyle}
          >
            {event.patient}
          </span>
          {short ? (
            // Short blocks keep the time beside the name, when the column is wide enough.
            <span className="hidden shrink-0 text-2xs tabular-nums text-contrast-medium @min-[9rem]:inline">
              {start}
            </span>
          ) : (
            <StatusIcon
              aria-hidden
              className="mt-0.5 size-3 shrink-0 text-contrast-medium"
            />
          )}
        </span>
        {short ? null : (
          <span className="block truncate text-2xs leading-4 tabular-nums text-contrast-medium">
            {start} · {TYPE_LABELS[event.appointmentType]}
          </span>
        )}
        {baseHeight >= 68 ? (
          <span className="block truncate text-2xs leading-4 text-contrast-medium">
            {event.doctor}
          </span>
        ) : null}
      </span>

      {movable ? (
        // The bottom edge stretches the appointment. A plain tap on it still opens
        // the appointment (on a 15-minute block the edge is half the block); the
        // click after a real stretch is dropped by the block's own consumeClick().
        <span
          aria-hidden
          {...resizer.bind}
          onPointerDown={(e) => {
            e.stopPropagation();
            resizer.bind.onPointerDown(e);
          }}
          className="group/handle absolute inset-x-0 bottom-0 flex h-2 cursor-ns-resize items-end justify-center"
        >
          <span className="mb-px h-0.5 w-5 bg-contrast-higher/0 transition-colors duration-150 group-hover/handle:bg-contrast-higher/35" />
        </span>
      ) : null}
    </motion.div>
  );
}
