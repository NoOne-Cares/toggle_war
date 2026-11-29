import { cn } from "@/utils/cn";

// The classic macOS activity indicator: twelve spokes that fade behind a
// stepped rotation. Colour follows `currentColor`.
export function ActivityIndicator({
  className,
  label = "Loading",
}: {
  className?: string;
  label?: string;
}) {
  return (
    <svg
      role="status"
      aria-label={label}
      viewBox="0 0 24 24"
      className={cn("activity-indicator size-5 text-contrast-medium", className)}
    >
      {Array.from({ length: 12 }).map((_, i) => (
        <line
          key={i}
          x1="12"
          y1="3"
          x2="12"
          y2="7"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          opacity={(i + 1) / 12}
          transform={`rotate(${i * 30} 12 12)`}
        />
      ))}
    </svg>
  );
}
