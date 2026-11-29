import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/utils/cn";

// Soft tinted labels: no borders, low-saturation fills, coloured text.
const badgeVariants = cva(
  "inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-md px-2 text-2xs font-medium whitespace-nowrap [&>svg]:pointer-events-none [&>svg]:size-3 transition-colors duration-150",
  {
    variants: {
      variant: {
        default: "bg-primary/12 text-primary-dark dark:text-primary",
        secondary: "bg-contrast-higher/[0.07] text-contrast-medium",
        success: "bg-success/12 text-success-dark dark:text-success",
        warning: "bg-warning/16 text-warning-darker dark:text-warning",
        info: "bg-primary/12 text-primary-dark dark:text-primary",
        destructive: "bg-error/12 text-error-dark dark:text-error",
        outline:
          "text-contrast-medium shadow-[inset_0_0_0_0.0625rem_var(--color-border)]",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

function Badge({
  className,
  variant,
  asChild = false,
  ...props
}: React.ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : "span";

  return (
    <Comp
      data-slot="badge"
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  );
}

export { Badge, badgeVariants };
