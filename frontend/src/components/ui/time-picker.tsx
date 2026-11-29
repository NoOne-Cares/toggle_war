import * as React from "react";
import { Clock } from "lucide-react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatTime, pad, parseTime, toTime24, type Period } from "@/lib/time";
import { cn } from "@/utils/cn";

const ROW = "h-8"; // 2rem: one wheel row
const PERIODS = ["AM", "PM"] as const;

const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

interface WheelProps<T extends string | number> {
  label: string;
  /** Rows that can't be chosen are dimmed and skipped. */
  isDisabled?: (option: T) => boolean;
  options: readonly T[];
  value: T | undefined;
  display?: (option: T) => string;
  onSelect: (option: T) => void;
  className?: string;
}

// One scrolling column. Picking a row scrolls it to the middle, under the highlight,
// like a picker wheel; the value updates live, with no OK step to wait for.
function Wheel<T extends string | number>({
  label,
  isDisabled,
  options,
  value,
  display = String,
  onSelect,
  className,
}: WheelProps<T>) {
  const ref = React.useRef<HTMLDivElement>(null);
  const first = React.useRef(true);

  // Centre the selected row: instantly when the picker opens, on a spring-like
  // ease afterwards (or not at all with reduced motion).
  React.useEffect(() => {
    const list = ref.current;
    const row = list?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!list || !row) return;
    const top = row.offsetTop - (list.clientHeight - row.offsetHeight) / 2;
    list.scrollTo({
      top,
      behavior: first.current || prefersReducedMotion() ? "auto" : "smooth",
    });
    first.current = false;
  }, [value]);

  const move = (delta: number) => {
    let index = options.findIndex((o) => o === value);
    // Step to the next row that can be chosen.
    for (;;) {
      const nextIndex = index + delta;
      if (nextIndex < 0 || nextIndex >= options.length) return;
      index = nextIndex;
      if (!isDisabled?.(options[index])) break;
    }
    onSelect(options[index]);
  };

  return (
    <div
      ref={ref}
      role="listbox"
      aria-label={label}
      tabIndex={0}
      onKeyDown={(e) => {
        const step: Record<string, () => void> = {
          ArrowDown: () => move(1),
          ArrowUp: () => move(-1),
          Home: () => onSelect(options[0]),
          End: () => onSelect(options[options.length - 1]),
        };
        if (step[e.key]) {
          e.preventDefault();
          step[e.key]();
        }
      }}
      className={cn(
        // Half a column of padding lets the first and last rows reach the middle.
        "h-40 snap-y snap-proximity overflow-y-auto overscroll-y-contain rounded-md py-16 outline-none [scrollbar-width:none]! [&::-webkit-scrollbar]:hidden!",
        "focus-visible:shadow-[0_0_0_0.125rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.4)]",
        className,
      )}
    >
      {options.map((option) => {
        const selected = option === value;
        const disabled = isDisabled?.(option) ?? false;
        return (
          <div
            key={option}
            role="option"
            aria-selected={selected}
            aria-disabled={disabled || undefined}
            onClick={() => {
              if (!disabled) onSelect(option);
            }}
            className={cn(
              ROW,
              "flex snap-center items-center justify-center rounded-md text-sm tabular-nums transition-colors duration-150 select-none",
              disabled
                ? "cursor-not-allowed text-contrast-low opacity-40"
                : "cursor-pointer",
              selected
                ? "bg-primary font-medium text-white"
                : !disabled &&
                    "text-contrast-higher hover:bg-contrast-higher/8 active:bg-contrast-higher/12",
            )}
          >
            {display(option)}
          </div>
        );
      })}
    </div>
  );
}

export interface TimePickerProps
  extends Omit<
    React.ComponentProps<"button">,
    "value" | "onChange" | "onBlur" | "type" | "children"
  > {
  /** 24h "HH:MM", the format the API uses. */
  value?: string;
  onChange: (value: string) => void;
  /** Earliest and latest time that can be chosen ("HH:MM"); the rest is dimmed. */
  min?: string;
  max?: string;
  /** Minute rows are this far apart (the current minute is always kept). */
  minuteStep?: number;
  /** Called when the picker closes, so forms can mark the field touched. */
  onBlur?: () => void;
  placeholder?: string;
}

/**
 * A time picker: a field that opens a small wheel picker (hour, minute, AM/PM).
 * Shows 12-hour time, stores 24-hour "HH:MM". Styled like Input and animated by Popover.
 */
function TimePicker({
  value,
  onChange,
  minuteStep = 5,
  min,
  max,
  placeholder = "Select time",
  className,
  onBlur,
  disabled,
  ...props
}: TimePickerProps) {
  const [open, setOpen] = React.useState(false);
  const time = parseTime(value);

  const hours = React.useMemo(
    () => Array.from({ length: 12 }, (_, i) => i + 1),
    [],
  );
  const minutes = React.useMemo(() => {
    const grid = Array.from(
      { length: Math.ceil(60 / minuteStep) },
      (_, i) => i * minuteStep,
    );
    // A stored time between steps (e.g. 08:07) must stay selectable.
    if (time && !grid.includes(time.minute)) grid.push(time.minute);
    return grid.sort((a, b) => a - b);
  }, [minuteStep, time]);

  const to24 = (hour: number, period: Period) =>
    (hour % 12) + (period === "PM" ? 12 : 0);
  const toMinutes = (v: string) => {
    const [h, m] = v.split(":").map(Number);
    return h * 60 + m;
  };
  const lowest = min ? toMinutes(min) : 0;
  const highest = max ? toMinutes(max) : 24 * 60 - 1;
  const allowed = (hour: number, minute: number, period: Period) => {
    const t = to24(hour, period) * 60 + minute;
    return t >= lowest && t <= highest;
  };
  const hourHasTime = (hour: number, period: Period) =>
    minutes.some((m) => allowed(hour, m, period));

  // Until a time exists, the first choice starts from a sensible morning default.
  const current = time ?? { hour: 9, minute: 0, period: "AM" as Period };
  const set = (patch: Partial<typeof current>) => {
    let next = { ...current, ...patch };
    // A pick that lands outside the allowed range slides to the nearest time that fits.
    if (!allowed(next.hour, next.minute, next.period)) {
      const hour = hourHasTime(next.hour, next.period)
        ? next.hour
        : hours.find((h) => hourHasTime(h, next.period));
      const minute =
        hour === undefined
          ? undefined
          : minutes.find((m) => allowed(hour, m, next.period));
      if (hour !== undefined && minute !== undefined) {
        next = { hour, minute, period: next.period };
      }
    }
    onChange(toTime24(next.hour, next.minute, next.period));
  };

  return (
    // Modal: inside a Dialog, the dialog's scroll lock swallows wheel and touch
    // scrolling everywhere but its own content, so the wheels could only be moved
    // by clicking. A modal popover takes the lock over and scrolls again.
    <Popover
      modal
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        // Closing counts as leaving the field, for "touched" validation.
        if (!next) onBlur?.();
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-haspopup="listbox"
          className={cn(
            "flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-md bg-bg-light px-3 py-1 text-left text-sm text-contrast-higher outline-none",
            "shadow-[0_0_0_0.0625rem_var(--color-border),0_0.0625rem_0.0625rem_hsl(0_0%_0%/0.04)] dark:bg-bg-lighter dark:shadow-[0_0_0_0.0625rem_var(--color-border)]",
            "transition-shadow duration-200 ease-apple",
            "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
            "focus-visible:shadow-[0_0_0_0.0625rem_var(--color-primary),0_0_0_0.21875rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.28)]",
            "aria-invalid:shadow-[0_0_0_0.0625rem_var(--color-error),0_0_0_0.21875rem_hsl(var(--color-error-h)_var(--color-error-s)_var(--color-error-l)/0.24)]",
            "data-[state=open]:shadow-[0_0_0_0.0625rem_var(--color-primary),0_0_0_0.21875rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.28)]",
            className,
          )}
          {...props}
        >
          <span
            className={cn("truncate tabular-nums", !time && "text-contrast-low")}
          >
            {formatTime(value) ?? placeholder}
          </span>
          <Clock className="size-4 shrink-0 text-contrast-medium" aria-hidden />
        </button>
      </PopoverTrigger>

      <PopoverContent align="start" className="w-auto p-2">
        <div className="relative flex gap-1">
          <Wheel
            label="Hour"
            isDisabled={(h) => !hourHasTime(h, current.period)}
            options={hours}
            value={time?.hour}
            onSelect={(hour) => set({ hour })}
            className="w-14"
          />
          <Wheel
            label="Minute"
            isDisabled={(m) => !allowed(current.hour, m, current.period)}
            options={minutes}
            value={time?.minute}
            display={pad as (n: number) => string}
            onSelect={(minute) => set({ minute })}
            className="w-14"
          />
          <Wheel
            label="AM or PM"
            isDisabled={(p) => !hours.some((h) => hourHasTime(h, p))}
            options={PERIODS}
            value={time?.period}
            onSelect={(period) => set({ period })}
            className="w-14"
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}

export { TimePicker };
