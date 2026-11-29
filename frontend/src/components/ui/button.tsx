import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/utils/cn";

// Native-feeling push buttons: flat fills, a hairline edge, and a colour shift
// (not a scale) for hover/press. Focus is the system-style soft accent ring.
const focusRing =
  "focus-visible:shadow-[0_0_0_0.21875rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.4)]";

const buttonVariants = cva(
  [
    "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-sm font-medium tracking-[-0.006em] outline-none shrink-0 select-none",
    "transition-[color,background-color,box-shadow,opacity] duration-150 ease-apple",
    "disabled:pointer-events-none disabled:opacity-45",
    focusRing,
    "[&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 [&_svg]:shrink-0",
  ],
  {
    variants: {
      variant: {
        // Accent-filled: the default action.
        default:
          "bg-primary text-white shadow-[inset_0_0.03125rem_0_hsl(0_0%_100%/0.22),0_0_0_0.03125rem_hsl(var(--color-primary-h)_var(--color-primary-s)_30%/0.6),0_0.0625rem_0.0625rem_hsl(0_0%_0%/0.1)] hover:bg-primary-dark active:bg-primary-darker",
        destructive:
          "bg-destructive text-white shadow-[inset_0_0.03125rem_0_hsl(0_0%_100%/0.2),0_0_0_0.03125rem_hsl(var(--color-error-h)_var(--color-error-s)_30%/0.6),0_0.0625rem_0.0625rem_hsl(0_0%_0%/0.1)] hover:bg-error-dark active:bg-error-darker",
        // Bordered white control, like a Mac push button.
        outline:
          "bg-bg-light text-contrast-higher shadow-[0_0_0_0.0625rem_var(--color-border),0_0.0625rem_0.0625rem_hsl(0_0%_0%/0.06)] hover:bg-bg active:bg-bg-dark dark:bg-bg-lighter dark:shadow-[0_0_0_0.0625rem_var(--color-border)] dark:hover:bg-bg-lighter/80",
        // Quiet tinted fill.
        secondary:
          "bg-contrast-higher/[0.06] text-contrast-higher hover:bg-contrast-higher/[0.1] active:bg-contrast-higher/[0.14]",
        ghost:
          "text-contrast-higher hover:bg-contrast-higher/[0.06] active:bg-contrast-higher/[0.1]",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-9 px-3.5 has-[>svg]:px-3",
        sm: "h-8 px-3 has-[>svg]:px-2.5",
        lg: "h-10 px-5 text-sm has-[>svg]:px-4",
        icon: "size-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot : "button";

  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
