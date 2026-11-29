import * as React from "react";
import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import { CheckIcon } from "lucide-react";

import { cn } from "@/utils/cn";

function Checkbox({
  className,
  ...props
}: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "peer grid size-4 shrink-0 place-items-center rounded-[0.3125rem] bg-bg-light outline-none",
        "shadow-[0_0_0_0.0625rem_var(--color-border),0_0.0625rem_0.0625rem_hsl(0_0%_0%/0.05)] dark:bg-bg-lighter dark:shadow-[0_0_0_0.0625rem_var(--color-border)]",
        "transition-[background-color,box-shadow] duration-150 ease-apple",
        "data-[state=checked]:bg-primary data-[state=checked]:text-white data-[state=checked]:shadow-[0_0_0_0.03125rem_var(--color-primary-dark)]",
        "focus-visible:shadow-[0_0_0_0.1875rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.4)]",
        "aria-invalid:shadow-[0_0_0_0.0625rem_var(--color-error)]",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="flex items-center justify-center text-current"
      >
        <CheckIcon className="size-3" strokeWidth={3} />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

export { Checkbox };
