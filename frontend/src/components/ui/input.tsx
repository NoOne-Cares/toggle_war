import * as React from "react";

import { cn } from "@/utils/cn";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "flex h-9 w-full min-w-0 rounded-md bg-bg-light px-3 py-1 text-sm text-contrast-higher outline-none",
        // Hairline edge + the faintest lift, like a native text field.
        "shadow-[0_0_0_0.0625rem_var(--color-border),0_0.0625rem_0.0625rem_hsl(0_0%_0%/0.04)] dark:bg-bg-lighter dark:shadow-[0_0_0_0.0625rem_var(--color-border)]",
        "transition-shadow duration-200 ease-apple",
        "placeholder:text-contrast-low",
        "selection:bg-primary selection:text-white",
        "file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-contrast-higher",
        "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
        // Focus: accent edge + soft system-style halo.
        "focus-visible:shadow-[0_0_0_0.0625rem_var(--color-primary),0_0_0_0.21875rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.28)]",
        "aria-invalid:shadow-[0_0_0_0.0625rem_var(--color-error),0_0_0_0.21875rem_hsl(var(--color-error-h)_var(--color-error-s)_var(--color-error-l)/0.24)]",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
