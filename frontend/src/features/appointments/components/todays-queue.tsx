import { CalendarPlus } from "lucide-react";

import { DENTAL_EMPTY_MEDIA, DentalScheduleIcon } from "@/components/dental-icons";

import { ErrorState } from "@/features/appointments/components/error-state";
import { StatusActions } from "@/features/appointments/components/status-actions";
import { StatusBadge } from "@/features/appointments/components/status-badge";
import type { ApiFailure } from "@/features/appointments/lib/api-error";
import {
  TYPE_LABELS,
  formatClock,
  type CalendarEvent,
} from "@/features/appointments/lib/appointments";

import { ActivityIndicator } from "@/components/ui/activity-indicator";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { cn } from "@/utils/cn";

interface TodaysQueueProps {
  events: CalendarEvent[];
  loading: boolean;
  failure: ApiFailure | null;
  onRetry: () => void;
  onSelect: (event: CalendarEvent) => void;
  onReschedule: (event: CalendarEvent) => void;
  onNew: () => void;
}

const ROW =
  "grid items-center gap-x-4 px-4 md:grid-cols-[5.5rem_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,0.8fr)_9.5rem_auto]";

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="group-panel flex min-w-0 flex-1 flex-col gap-0.5 px-2.5 py-2 sm:px-4 sm:py-3 dark:bg-bg-light">
      <span className="text-lg leading-none font-semibold tracking-tight tabular-nums text-contrast-higher sm:text-2xl">
        {value}
      </span>
      <span className="truncate text-2xs text-contrast-medium sm:text-xs">
        {label}
      </span>
    </div>
  );
}

export function TodaysQueue({
  events,
  loading,
  failure,
  onRetry,
  onSelect,
  onReschedule,
  onNew,
}: TodaysQueueProps) {
  const sorted = [...events].sort(
    (a, b) => a.start.getTime() - b.start.getTime(),
  );
  const count = (...statuses: string[]) =>
    events.filter((e) => statuses.includes(e.status)).length;

  if (failure && events.length === 0) {
    return <ErrorState failure={failure} onRetry={onRetry} />;
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="grid grid-cols-4 gap-2 sm:gap-3">
        <Stat
          label="Scheduled"
          value={count("requested", "confirmed", "rescheduled")}
        />
        <Stat label="Waiting" value={count("checked_in")} />
        <Stat label="In consultation" value={count("in_consultation")} />
        <Stat label="Completed" value={count("completed")} />
      </div>

      <div className="group-panel flex min-h-72 flex-1 flex-col overflow-hidden dark:bg-bg-light">
        <div
          className={cn(
            ROW,
            "hidden shrink-0 py-2 text-xs font-medium text-contrast-medium shadow-[0_0.0625rem_0_var(--color-border)] md:grid",
          )}
        >
          <span>Time</span>
          <span>Patient</span>
          <span>Dentist</span>
          <span>Type</span>
          <span>Status</span>
          <span className="w-36" />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {loading ? (
            <div
              className="flex h-full min-h-56 flex-col items-center justify-center gap-2"
              aria-busy="true"
            >
              <ActivityIndicator className="size-6" label="Loading queue" />
              <p className="text-sm text-contrast-medium">Loading queue…</p>
            </div>
          ) : sorted.length === 0 ? (
            <Empty className="h-full py-16">
              <EmptyHeader>
                <EmptyMedia variant="icon" className={DENTAL_EMPTY_MEDIA}>
                  <DentalScheduleIcon className="size-8" />
                </EmptyMedia>
                <EmptyTitle>No appointments today</EmptyTitle>
                <EmptyDescription>
                  Booked appointments for today will line up here for check-in.
                </EmptyDescription>
              </EmptyHeader>
              <Button size="sm" onClick={onNew}>
                <CalendarPlus />
                New appointment
              </Button>
            </Empty>
          ) : (
            <ul className="divide-y divide-border">
              {sorted.map((event) => (
                <li
                  key={event.id}
                  className={cn(
                    ROW,
                    "relative gap-y-2 py-3 transition-colors duration-150 hover:bg-contrast-higher/[0.03]",
                  )}
                >
                  <span className="text-sm font-medium tabular-nums text-contrast-higher">
                    {formatClock(event.start)}
                  </span>

                  <button
                    type="button"
                    onClick={() => onSelect(event)}
                    className="truncate text-left text-sm font-medium text-contrast-higher outline-none after:absolute after:inset-0 focus-visible:after:rounded-lg focus-visible:after:shadow-[inset_0_0_0_0.125rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.5)]"
                  >
                    {event.patient}
                  </button>

                  <span className="flex min-w-0 items-center gap-2 text-sm text-contrast-higher">
                    <span
                      aria-hidden
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: event.color }}
                    />
                    <span className="truncate">{event.doctor}</span>
                  </span>

                  <span className="truncate text-sm text-contrast-medium">
                    {TYPE_LABELS[event.appointmentType]}
                  </span>

                  <StatusBadge status={event.status} className="w-fit" />

                  <div className="relative z-1 flex justify-start md:w-36 md:justify-end">
                    <StatusActions
                      appointment={event}
                      patient={event.patient}
                      showNext={false}
                      onReschedule={() => onReschedule(event)}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
