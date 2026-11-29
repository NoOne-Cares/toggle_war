import { Field } from "@/features/appointments/components/form-field";
import { DURATION_PRESETS } from "@/features/appointments/lib/appointments";

import { Input } from "@/components/ui/input";
import { cn } from "@/utils/cn";

interface DurationFieldProps {
  value: string;
  onChange: (value: string) => void;
  error?: string;
  invalid?: boolean;
}

// One row, one height: presets as a segmented control, then a custom value.
export function DurationField({
  value,
  onChange,
  error,
  invalid,
}: DurationFieldProps) {
  const minutes = Number(value);
  return (
    <Field label="Duration" htmlFor="appt-duration" error={error}>
      <div className="flex items-center gap-2">
        <div
          role="group"
          aria-label="Common durations"
          className="flex h-9 min-w-0 flex-1 items-center rounded-lg bg-contrast-higher/6 p-0.5"
        >
          {DURATION_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              aria-pressed={minutes === preset}
              onClick={() => onChange(String(preset))}
              className={cn(
                "h-full min-w-0 flex-1 rounded-md px-1 text-sm font-medium tabular-nums outline-none transition-[background-color,color,box-shadow] duration-200 ease-apple",
                "focus-visible:shadow-[0_0_0_0.1875rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.4)]",
                minutes === preset
                  ? "bg-bg-light text-contrast-higher shadow-[0_0_0_0.0625rem_var(--color-border),0_0.0625rem_0.125rem_hsl(0_0%_0%/0.1)] dark:bg-contrast-higher/[0.16] dark:shadow-none"
                  : "text-contrast-medium hover:text-contrast-higher",
              )}
            >
              {preset}
            </button>
          ))}
        </div>
        <div className="relative w-24 shrink-0">
          <Input
            id="appt-duration"
            inputMode="numeric"
            autoComplete="off"
            aria-label="Duration in minutes"
            className="pr-10 tabular-nums"
            value={value}
            aria-invalid={invalid || undefined}
            onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
          />
          <span
            aria-hidden
            className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-contrast-medium"
          >
            min
          </span>
        </div>
      </div>
    </Field>
  );
}
