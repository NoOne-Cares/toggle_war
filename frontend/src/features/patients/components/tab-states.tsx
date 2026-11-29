import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { ActivityIndicator } from "@/components/ui/activity-indicator";
import { cn } from "@/utils/cn";

/** Simple centred loader for a tab while its data loads. */
export function TabLoading({ label }: { label: string }) {
  return (
    <div
      className="flex min-h-56 flex-col items-center justify-center gap-2"
      aria-busy="true"
    >
      <ActivityIndicator className="size-6" label={label} />
      <p className="text-sm text-contrast-medium">{label}…</p>
    </div>
  );
}

export function TabError({
  title,
  onRetry,
}: {
  title: string;
  onRetry: () => void;
}) {
  return (
    <div className="flex min-h-56 flex-col items-center justify-center gap-2 text-center">
      <p className="text-sm font-semibold text-contrast-higher">{title}</p>
      <p className="text-sm text-contrast-medium">
        Check your connection and try again.
      </p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}

/** A quiet panel that holds a table, so it scrolls sideways on narrow screens. */
export function TablePanel({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("group-panel overflow-x-auto dark:bg-bg-light", className)}>
      {children}
    </div>
  );
}
