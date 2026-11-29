import * as React from "react";
import { Check, ChevronsUpDown } from "lucide-react";

import {
  allTimeZones,
  timeZoneLabel,
} from "@/features/appointments/lib/timezone";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/utils/cn";

export interface TimezoneSelectProps
  extends Omit<
    React.ComponentProps<"button">,
    "value" | "onChange" | "onBlur" | "type" | "children"
  > {
  /** IANA zone name, e.g. "Asia/Kolkata". */
  value?: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
}

/**
 * A searchable list of every IANA timezone. Styled like Input and the other pickers,
 * with each zone's current UTC offset beside its name.
 */
function TimezoneSelect({
  value,
  onChange,
  onBlur,
  className,
  disabled,
  ...props
}: TimezoneSelectProps) {
  const [open, setOpen] = React.useState(false);
  const zones = React.useMemo(() => allTimeZones(value), [value]);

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
          <span className={cn("truncate", !value && "text-contrast-low")}>
            {value ? timeZoneLabel(value) : "Select a timezone"}
          </span>
          <ChevronsUpDown
            className="size-4 shrink-0 text-contrast-medium"
            aria-hidden
          />
        </button>
      </PopoverTrigger>

      <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)] p-0">
        <Command
          // Match on the name as typed ("kolkata", "asia", "gmt+5").
          filter={(itemValue, search) =>
            timeZoneLabel(itemValue)
              .toLowerCase()
              .includes(search.trim().toLowerCase())
              ? 1
              : 0
          }
        >
          <CommandInput placeholder="Search city or region..." />
          <CommandList>
            <CommandEmpty>No timezone found.</CommandEmpty>
            <CommandGroup>
              {zones.map((zone) => (
                <CommandItem
                  key={zone}
                  value={zone}
                  onSelect={() => {
                    onChange(zone);
                    setOpen(false);
                  }}
                  className="flex items-center justify-between gap-2"
                >
                  <span className="truncate">{timeZoneLabel(zone)}</span>
                  <Check
                    className={cn(
                      "size-4 shrink-0",
                      zone === value ? "opacity-100" : "opacity-0",
                    )}
                  />
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export { TimezoneSelect };
