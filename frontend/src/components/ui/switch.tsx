import * as React from "react";
import * as SwitchPrimitive from "@radix-ui/react-switch";

import { cn } from "@/utils/cn";

function Switch({
  className,
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "peer inline-flex h-[1.375rem] w-[2.375rem] shrink-0 items-center rounded-full p-[0.125rem] outline-none",
        "transition-[background-color,box-shadow] duration-200 ease-apple",
        "data-[state=checked]:bg-primary data-[state=unchecked]:bg-contrast-higher/[0.16]",
        "focus-visible:shadow-[0_0_0_0.21875rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.4)]",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block size-[1.125rem] rounded-full bg-white shadow-[0_0_0_0.03125rem_hsl(0_0%_0%/0.06),0_0.0625rem_0.1875rem_hsl(0_0%_0%/0.28)] transition-transform duration-200 ease-apple data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0"
      />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
