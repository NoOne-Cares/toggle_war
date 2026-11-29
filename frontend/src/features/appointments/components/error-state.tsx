import { TriangleAlert } from "lucide-react";

import type { ApiFailure } from "@/features/appointments/lib/api-error";

import { Button } from "@/components/ui/button";

interface ErrorStateProps {
  failure: ApiFailure;
  onRetry: () => void;
}

// A failed load. Permission and session problems say so plainly and don't
// offer a retry that can't work.
export function ErrorState({ failure, onRetry }: ErrorStateProps) {
  const { status } = failure;
  const title =
    status === 401
      ? "Session expired"
      : status === 403
        ? "No access to appointments"
        : "Couldn't load appointments";
  const canRetry = status !== 401 && status !== 403;

  return (
    <div
      role="alert"
      className="group-panel flex min-h-72 flex-1 flex-col items-center justify-center gap-2 p-6 text-center dark:bg-bg-light"
    >
      <div className="mb-1 grid size-12 place-items-center rounded-xl bg-contrast-higher/6 text-contrast-medium">
        <TriangleAlert className="size-6" strokeWidth={1.6} />
      </div>
      <p className="text-sm font-semibold text-contrast-higher">{title}</p>
      <p className="max-w-sm text-sm text-contrast-medium">{failure.message}</p>
      {status === 401 ? (
        <Button size="sm" onClick={() => window.location.assign("/auth/login")}>
          Sign in
        </Button>
      ) : canRetry ? (
        <Button variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}
