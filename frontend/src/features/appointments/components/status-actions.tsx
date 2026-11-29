import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { toast } from "sonner";

import {
  APPOINTMENT_STATUSES,
  type Appointment,
  type AppointmentStatus,
} from "@/features/appointments/api/appointments-api";
import { useUpdateStatus } from "@/features/appointments/hooks/use-appointments";
import { parseApiError } from "@/features/appointments/lib/api-error";
import {
  CONFIRM_STATUSES,
  NEXT_STEP,
  STATUS_META,
  TERMINAL_STATUSES,
} from "@/features/appointments/lib/appointments";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/utils/cn";

// Finishing, no-show and cancelling all move the dentist's later appointments (server side).
const REFLOWS: ReadonlySet<AppointmentStatus> = new Set([
  "completed",
  "no_show",
  "cancelled",
]);

interface StatusActionsProps {
  appointment: Appointment;
  patient: string;
  size?: "sm" | "default";
  /** Show the one-tap next step (Confirm, Check in…) beside the menu. */
  showNext?: boolean;
  /** Opens the reschedule dialog. "Reschedule" in the menu does that instead of setting a status. */
  onReschedule?: () => void;
  /** Called after a change goes through, e.g. to close a sheet. */
  onChanged?: (status: AppointmentStatus) => void;
}

/**
 * Status changes via PATCH /appointments/{id}/status: the next step of the flow
 * as one tap, every other status in a menu. Nothing is offered once the
 * appointment is in a terminal status, because the API refuses it.
 */
export function StatusActions({
  appointment,
  patient,
  size = "sm",
  showNext = true,
  onReschedule,
  onChanged,
}: StatusActionsProps) {
  const update = useUpdateStatus();
  const [confirming, setConfirming] = useState<AppointmentStatus | null>(null);

  if (TERMINAL_STATUSES.has(appointment.status)) return null;

  const next = NEXT_STEP[appointment.status];
  const others = APPOINTMENT_STATUSES.filter(
    (s) =>
      s !== appointment.status && (s !== "rescheduled" || Boolean(onReschedule)),
  );

  const change = (status: AppointmentStatus) => {
    update.mutate(
      { id: appointment.id, status },
      {
        onSuccess: () => {
          toast.success(`${patient}: ${STATUS_META[status].label}`, {
            description: REFLOWS.has(status)
              ? "The dentist's later appointments were adjusted."
              : undefined,
          });
          onChanged?.(status);
        },
        onError: (error) => {
          const failure = parseApiError(error, "Couldn't update the status.");
          toast.error(
            failure.status === 404
              ? "This appointment no longer exists."
              : failure.message,
          );
        },
      },
    );
  };

  const request = (status: AppointmentStatus) => {
    if (status === "rescheduled") {
      onReschedule?.();
      return;
    }
    if (CONFIRM_STATUSES.has(status)) setConfirming(status);
    else change(status);
  };

  return (
    <>
      <div className="flex items-center gap-1.5">
        {next && showNext ? (
          <Button
            size={size}
            disabled={update.isPending}
            onClick={() => request(next.status)}
          >
            {next.label}
          </Button>
        ) : null}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size={size}
              variant="outline"
              disabled={update.isPending}
              aria-label={`Change status for ${patient}`}
            >
              Status
              <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-44">
            <DropdownMenuLabel>Set status</DropdownMenuLabel>
            {others
              .filter((s) => !CONFIRM_STATUSES.has(s))
              .map((status) => (
                <StatusItem key={status} status={status} onPick={request} />
              ))}
            <DropdownMenuSeparator />
            {others
              .filter((s) => CONFIRM_STATUSES.has(s))
              .map((status) => (
                <StatusItem key={status} status={status} onPick={request} />
              ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <AlertDialog
        open={confirming !== null}
        onOpenChange={(open) => {
          if (!open) setConfirming(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirming === "no_show"
                ? "Mark as no show?"
                : "Cancel this appointment?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium text-contrast-higher">
                {patient}
              </span>
              &apos;s appointment will be closed and can&apos;t be reopened.
              The dentist&apos;s later appointments that day move{" "}
              {confirming === "no_show" ? "to fit the time actually used" : "earlier to close the gap"}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep appointment</AlertDialogCancel>
            <button
              type="button"
              className={cn(buttonVariants({ variant: "destructive" }))}
              onClick={() => {
                if (confirming) change(confirming);
                setConfirming(null);
              }}
            >
              {confirming === "no_show" ? "Mark as no show" : "Cancel appointment"}
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function StatusItem({
  status,
  onPick,
}: {
  status: AppointmentStatus;
  onPick: (status: AppointmentStatus) => void;
}) {
  const { icon: Icon } = STATUS_META[status];
  // Not a status to set: it opens the reschedule dialog.
  const label =
    status === "rescheduled" ? "Reschedule" : STATUS_META[status].label;
  return (
    <DropdownMenuItem
      variant={CONFIRM_STATUSES.has(status) ? "destructive" : undefined}
      onSelect={() => onPick(status)}
    >
      <Icon />
      {label}
    </DropdownMenuItem>
  );
}
