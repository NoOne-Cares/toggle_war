import { cn } from "@/utils/cn";

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn(
        "animate-pulse rounded-md bg-contrast-higher/[0.07] [animation-duration:1.8s]",
        className,
      )}
      {...props}
    />
  );
}

export { Skeleton };
