import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";

import { cn } from "@/utils/cn";

function Tabs({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      className={cn("flex flex-col gap-4", className)}
      {...props}
    />
  );
}

// A segmented control: a recessed track with a raised selection.
function TabsList({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={cn(
        "inline-flex h-8 w-fit items-center justify-center rounded-lg bg-contrast-higher/[0.06] p-0.5",
        className,
      )}
      {...props}
    />
  );
}

function TabsTrigger({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        "inline-flex h-full flex-1 items-center justify-center gap-1.5 rounded-md px-3 text-sm font-medium tracking-[-0.006em] whitespace-nowrap text-contrast-medium outline-none",
        "transition-[color,background-color,box-shadow] duration-200 ease-apple",
        "hover:text-contrast-higher",
        "data-[state=active]:bg-bg-light data-[state=active]:text-contrast-higher data-[state=active]:shadow-[0_0_0_0.0625rem_var(--color-border),0_0.0625rem_0.125rem_hsl(0_0%_0%/0.1)]",
        "dark:data-[state=active]:bg-contrast-higher/[0.16] dark:data-[state=active]:shadow-none",
        "focus-visible:shadow-[0_0_0_0.1875rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.4)]",
        "disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    />
  );
}

function TabsContent({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn(
        "flex-1 outline-none data-[state=active]:animate-in data-[state=active]:fade-in-0 data-[state=active]:duration-300",
        className,
      )}
      {...props}
    />
  );
}

export { Tabs, TabsList, TabsTrigger, TabsContent };
