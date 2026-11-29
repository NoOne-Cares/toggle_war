import type { AppointmentStatus } from "@/features/appointments/api/appointments-api";
import { STATUS_META } from "@/features/appointments/lib/appointments";
import { cn } from "@/utils/cn";

// Plain text, lightly tinted by meaning: no pill, no icon.
const TONE = {
  default: "text-primary-dark dark:text-primary",
  secondary: "text-contrast-medium",
  success: "text-success-dark dark:text-success",
  warning: "text-warning-darker dark:text-warning",
  destructive: "text-error-dark dark:text-error",
} as const;

export function StatusBadge({
  status,
  className,
}: {
  status: AppointmentStatus;
  className?: string;
}) {
  const { label, variant } = STATUS_META[status];
  return (
    <span className={cn("text-sm font-medium", TONE[variant], className)}>
      {label}
    </span>
  );
}
