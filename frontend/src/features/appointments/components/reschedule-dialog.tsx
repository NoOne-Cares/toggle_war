import { useState } from "react";
import { format } from "date-fns";
import { toast } from "sonner";

import {
  APPOINTMENT_TYPES,
  type AppointmentType,
  type ReschedulePatch,
} from "@/features/appointments/api/appointments-api";
import { DurationField } from "@/features/appointments/components/duration-field";
import { Field } from "@/features/appointments/components/form-field";
import { useReschedule } from "@/features/appointments/hooks/use-appointments";
import {
  parseApiError,
  type ApiFailure,
} from "@/features/appointments/lib/api-error";
import {
  TYPE_LABELS,
  appointmentMinutes,
  doctorColorOf,
  toDateKey,
  type CalendarEvent,
} from "@/features/appointments/lib/appointments";
import type { OrgUser } from "@/features/users/api/users-api";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { TimePicker } from "@/components/ui/time-picker";
import { parseDate } from "@/lib/time";

interface RescheduleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  event: CalendarEvent | null;
  doctors: OrgUser[];
  timeZone: string;
}

export function RescheduleDialog(props: RescheduleDialogProps) {
  // The form mounts only while open, so it always starts from the appointment as it is now.
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-[30rem]">
        {props.open && props.event ? (
          <RescheduleForm {...props} event={props.event} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

const clock24 = (d: Date) => format(d, "HH:mm");

function RescheduleForm({
  onOpenChange,
  event,
  doctors,
  timeZone,
}: RescheduleDialogProps & { event: CalendarEvent }) {
  const reschedule = useReschedule(timeZone);

  const initial = {
    doctorId: event.doctorId,
    type: event.appointmentType,
    date: toDateKey(event.start),
    time: clock24(event.start),
    duration: String(appointmentMinutes(event)),
    notes: event.notes ?? "",
  };

  const [doctorId, setDoctorId] = useState(initial.doctorId);
  const [type, setType] = useState<AppointmentType>(initial.type);
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  const [duration, setDuration] = useState(initial.duration);
  const [notes, setNotes] = useState(initial.notes);
  const [failure, setFailure] = useState<ApiFailure | null>(null);

  const minutes = Number(duration);
  const day = parseDate(date);

  // Any day and any hour can be chosen, clinic hours or not.
  const valid =
    Boolean(doctorId && day && time) && Number.isInteger(minutes) && minutes >= 1;

  // Only what changed goes to the API; what is left out carries over.
  const patch: ReschedulePatch = {};
  if (doctorId !== initial.doctorId) patch.doctorId = doctorId;
  if (type !== initial.type) patch.appointmentType = type;
  if (date !== initial.date) patch.date = date;
  if (time !== initial.time) patch.startTime = time;
  if (duration !== initial.duration && minutes >= 1) {
    patch.durationMinutes = minutes;
  }
  if (notes.trim() !== initial.notes.trim()) patch.notes = notes.trim();
  const changed = Object.keys(patch).length > 0;

  const conflict = failure?.status === 409;
  const clear = () => setFailure(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || !changed || !day) return;
    const [h, m] = time.split(":").map(Number);
    setFailure(null);
    reschedule.mutate(
      {
        id: event.id,
        patch,
        start: new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m),
        minutes,
      },
      {
        onSuccess: () => {
          toast.success(`Updated ${event.patient}'s appointment`);
          onOpenChange(false);
        },
        onError: (error) =>
          setFailure(parseApiError(error, "Couldn't update the appointment.")),
      },
    );
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>Reschedule</DialogTitle>
        <DialogDescription>
          Change the dentist or the slot for {event.patient}. You can also drag
          an appointment on the calendar.
        </DialogDescription>
      </DialogHeader>

      {failure ? (
        <Alert variant="destructive">
          {conflict ? <AlertTitle>Time not available</AlertTitle> : null}
          <AlertDescription>{failure.message}</AlertDescription>
        </Alert>
      ) : null}

      <Field label="Dentist">
        <Select
          value={doctorId}
          onValueChange={(v) => {
            setDoctorId(v);
            clear();
          }}
        >
          <SelectTrigger className="w-full" aria-invalid={conflict || undefined}>
            <SelectValue placeholder="Select a dentist" />
          </SelectTrigger>
          <SelectContent>
            {doctors.map((d) => (
              <SelectItem key={d.id} value={d.id}>
                <span className="flex items-center gap-2">
                  <span
                    aria-hidden
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: doctorColorOf(d) }}
                  />
                  {d.displayName}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Date">
          <DatePicker
            value={date}
            aria-invalid={conflict || undefined}
            onChange={(v) => {
              setDate(v);
              clear();
            }}
          />
        </Field>
        <Field label="Start time">
          <TimePicker
            value={time}
            minuteStep={5}
            aria-invalid={conflict || undefined}
            onChange={(v) => {
              setTime(v);
              clear();
            }}
          />
        </Field>
      </div>

      <Field label="Appointment type">
        <Select value={type} onValueChange={(v) => setType(v as AppointmentType)}>
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {APPOINTMENT_TYPES.map((t) => (
              <SelectItem key={t} value={t}>
                {TYPE_LABELS[t]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      <DurationField
        value={duration}
        invalid={conflict || !(minutes >= 1)}
        error={!(minutes >= 1) ? "Duration must be at least 1 minute." : undefined}
        onChange={(v) => {
          setDuration(v);
          clear();
        }}
      />

      <Field label="Notes" htmlFor="resched-notes">
        <Textarea
          id="resched-notes"
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </Field>

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          disabled={reschedule.isPending}
          onClick={() => onOpenChange(false)}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={!valid || !changed || reschedule.isPending}>
          {reschedule.isPending ? <Spinner className="text-white" /> : null}
          {reschedule.isPending ? "Saving…" : "Save changes"}
        </Button>
      </DialogFooter>
    </form>
  );
}
