import * as React from "react";

import { cn } from "@/utils/cn";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-16 w-full rounded-md bg-bg-dark px-3 py-2 text-base text-contrast-higher outline-none",
        "shadow-[0_0_0_0.0625rem_var(--color-contrast-lower)] transition-[color,box-shadow]",
        "placeholder:text-contrast-low",
        "disabled:cursor-not-allowed disabled:opacity-50",
        "md:text-sm",
        "focus-visible:bg-bg-light focus-visible:shadow-[0_0_0_0.09375rem_var(--color-primary)]",
        "aria-invalid:shadow-[0_0_0_0.09375rem_var(--color-error)]",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
