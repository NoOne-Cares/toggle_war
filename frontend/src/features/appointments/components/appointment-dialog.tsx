import { format } from "date-fns";
import { CalendarClock } from "lucide-react";

import { StatusActions } from "@/features/appointments/components/status-actions";
import { StatusBadge } from "@/features/appointments/components/status-badge";
import {
  TERMINAL_STATUSES,
  TYPE_LABELS,
  appointmentMinutes,
  formatClock,
  formatDuration,
  type CalendarEvent,
} from "@/features/appointments/lib/appointments";
import {
  SettingsGroup,
  SettingsRow,
} from "@/features/dashboard/components/page";
import type { Patient } from "@/features/patients/api/patients-api";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface AppointmentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  event: CalendarEvent | null;
  patient?: Patient;
  onReschedule: () => void;
  onEditPatient: () => void;
}

// The appointment as booked, with what can still change: its status, its slot
// and dentist (Reschedule), and the patient's details.
export function AppointmentDialog({
  open,
  onOpenChange,
  event,
  patient,
  onReschedule,
  onEditPatient,
}: AppointmentDialogProps) {
  const closed = event ? TERMINAL_STATUSES.has(event.status) : false;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[26rem]">
        {event ? (
          <>
            <DialogHeader className="flex-row items-stretch gap-3 pr-8 text-left">
              <div className="flex min-w-0 flex-col gap-1.5">
                <StatusBadge status={event.status} className="w-fit" />
                <DialogTitle className="leading-tight">
                  {event.patient}
                </DialogTitle>
                <DialogDescription>
                  {format(event.start, "EEEE, d MMMM yyyy")}
                </DialogDescription>
              </div>
            </DialogHeader>

            <div className="flex flex-wrap gap-2">
              {closed ? null : (
                <Button size="sm" onClick={onReschedule}>
                  <CalendarClock />
                  Reschedule
                </Button>
              )}
              <Button
                variant={closed ? "default" : "outline"}
                size="sm"
                disabled={!patient}
                onClick={onEditPatient}
              >
                Edit patient
              </Button>
              {/* Status changes live up here with the other actions; the next step is
                  reached through this menu rather than a separate button. */}
              <StatusActions
                appointment={event}
                patient={event.patient}
                showNext={false}
                onReschedule={onReschedule}
              />
            </div>

            <SettingsGroup className="h-auto">
              <SettingsRow label="Starts">
                <span className="tabular-nums text-contrast-higher">
                  {formatClock(event.start)}
                </span>
              </SettingsRow>
              <SettingsRow label="Duration">
                <span className="tabular-nums text-contrast-higher">
                  {formatDuration(appointmentMinutes(event))}
                </span>
              </SettingsRow>
              {event.status === "completed" ? (
                <SettingsRow label="Ended">
                  <span className="tabular-nums text-contrast-higher">
                    {formatClock(event.end)}
                  </span>
                </SettingsRow>
              ) : null}
              <SettingsRow label="Dentist">
                <span className="flex items-center gap-2 text-contrast-higher">
                  <span
                    aria-hidden
                    className="size-2.5 rounded-full"
                    style={{ backgroundColor: event.color }}
                  />
                  {event.doctor}
                </span>
              </SettingsRow>
              <SettingsRow label="Type">
                <span className="text-contrast-higher">
                  {TYPE_LABELS[event.appointmentType]}
                </span>
              </SettingsRow>
              {patient?.phone ? (
                <SettingsRow label="Phone">
                  <a
                    href={`tel:${patient.phone}`}
                    className="tabular-nums text-primary hover:underline"
                  >
                    {patient.phone}
                  </a>
                </SettingsRow>
              ) : null}
            </SettingsGroup>

            {event.notes ? (
              <div className="flex flex-col gap-1.5">
                <h3 className="px-1 text-sm font-semibold tracking-[-0.006em]">
                  Notes
                </h3>
                <p className="group-panel px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap text-contrast-higher dark:bg-bg-light">
                  {event.notes}
                </p>
              </div>
            ) : null}

            {closed ? (
              <p className="text-xs text-contrast-medium">
                This appointment is closed, so its status can&apos;t be changed.
              </p>
            ) : null}
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
