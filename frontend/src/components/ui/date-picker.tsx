import * as React from "react";
import { format } from "date-fns";
import { CalendarDays } from "lucide-react";

import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { parseDate } from "@/lib/time";
import { cn } from "@/utils/cn";

const API_DATE = "yyyy-MM-dd";

export interface DatePickerProps
  extends Omit<
    React.ComponentProps<"button">,
    "value" | "onChange" | "onBlur" | "type" | "children"
  > {
  /** "yyyy-MM-dd", the format the API uses. */
  value?: string;
  onChange: (value: string) => void;
  /** Earliest choosable day ("yyyy-MM-dd"); earlier days are greyed out. */
  min?: string;
  /** Called when the picker closes, so forms can mark the field touched. */
  onBlur?: () => void;
  placeholder?: string;
}

/**
 * A date picker: a field that opens the calendar in a popover. Shows a friendly
 * date, stores "yyyy-MM-dd". Styled like Input and TimePicker.
 */
function DatePicker({
  value,
  onChange,
  placeholder = "Select date",
  min,
  className,
  onBlur,
  disabled,
  ...props
}: DatePickerProps) {
  const [open, setOpen] = React.useState(false);
  const date = parseDate(value);
  const minDate = parseDate(min);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) onBlur?.();
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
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
          <span className={cn("truncate", !date && "text-contrast-low")}>
            {date ? format(date, "EEE, d MMM yyyy") : placeholder}
          </span>
          <CalendarDays
            className="size-4 shrink-0 text-contrast-medium"
            aria-hidden
          />
        </button>
      </PopoverTrigger>

      <PopoverContent align="start" className="w-auto p-0">
        <Calendar
          mode="single"
          selected={date}
          defaultMonth={date}
          weekStartsOn={1}
          disabled={minDate ? { before: minDate } : undefined}
          onSelect={(next) => {
            if (!next) return;
            onChange(format(next, API_DATE));
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

export { DatePicker };
