import { useState } from "react";
import { toast } from "sonner";
import { format } from "date-fns";

import {
  APPOINTMENT_TYPES,
  type AppointmentType,
  type BookAppointmentPayload,
} from "@/features/appointments/api/appointments-api";
import { DurationField } from "@/features/appointments/components/duration-field";
import {
  Field,
  FieldError,
} from "@/features/appointments/components/form-field";
import { PatientPicker } from "@/features/appointments/components/patient-picker";
import { useBookAppointment } from "@/features/appointments/hooks/use-appointments";
import {
  parseApiError,
  type ApiFailure,
} from "@/features/appointments/lib/api-error";
import {
  DEFAULT_DURATION,
  TYPE_LABELS,
  doctorColorOf,
  patientName,
} from "@/features/appointments/lib/appointments";
import { fromApi } from "@/features/appointments/lib/timezone";
import type { Patient } from "@/features/patients/api/patients-api";
import type { OrgUser } from "@/features/users/api/users-api";

import { PhoneInput } from "@/components/phone-input";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { TimePicker } from "@/components/ui/time-picker";
import { parseDate } from "@/lib/time";

export interface NewAppointmentInitial {
  /** yyyy-MM-dd */
  date: string;
  /** 24h HH:MM */
  time: string;
  doctorId?: string;
}

interface NewAppointmentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial: NewAppointmentInitial;
  doctors: OrgUser[];
  /** The clinic's IANA timezone, to read the booked time back correctly. */
  timeZone: string;
  /** Called with the booked day, so the calendar can jump to it. */
  onBooked: (date: Date) => void;
}

export function NewAppointmentDialog(props: NewAppointmentDialogProps) {
  // The form mounts only while open, so every booking starts clean.
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-[34rem]">
        {props.open ? <BookingForm {...props} /> : null}
      </DialogContent>
    </Dialog>
  );
}

const GENDERS = ["Male", "Female", "Other"] as const;

type Errors = Partial<Record<string, string>>;

function BookingForm({
  onOpenChange,
  initial,
  doctors,
  timeZone,
  onBooked,
}: NewAppointmentDialogProps) {
  const book = useBookAppointment();

  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [patient, setPatient] = useState<Patient | null>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [phoneValid, setPhoneValid] = useState(false);
  const [email, setEmail] = useState("");
  const [age, setAge] = useState("");
  const [gender, setGender] = useState("");
  const [addr, setAddr] = useState({ line1: "", city: "", state: "", postalCode: "" });

  const [chosenDoctorId, setDoctorId] = useState(initial.doctorId ?? "");
  // A clinic with one dentist books with them. Derived, not stored, so it also
  // holds when the dentist list arrives after the dialog opened.
  const doctorId =
    chosenDoctorId || (doctors.length === 1 ? doctors[0].id : "");
  const [type, setType] = useState<AppointmentType>("consultation");
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  const [duration, setDuration] = useState(String(DEFAULT_DURATION));
  const [notes, setNotes] = useState("");

  const [submitted, setSubmitted] = useState(false);
  const [failure, setFailure] = useState<ApiFailure | null>(null);

  const minutes = Number(duration);

  const errors: Errors = {};
  if (mode === "existing") {
    if (!patient) errors.patientId = "Choose a patient, or register a new one.";
  } else {
    if (!firstName.trim()) errors.firstName = "Enter a first name.";
    if (!lastName.trim()) errors.lastName = "Enter a last name.";
    if (!phone) errors.phone = "Enter a phone number.";
    else if (!phoneValid) errors.phone = "Enter a valid phone number.";
    if (email && !/^\S+@\S+\.\S+$/.test(email.trim())) {
      errors.email = "Enter a valid email address.";
    }
    if (age && !(Number.isInteger(Number(age)) && Number(age) >= 0 && Number(age) <= 150)) {
      errors.age = "Age must be between 0 and 150.";
    }
  }
  if (!doctorId) errors.doctorId = "Choose a dentist.";
  if (!parseDate(date)) errors.date = "Choose a date.";
  if (!time) errors.startTime = "Choose a start time.";
  if (!Number.isInteger(minutes) || minutes < 1) {
    errors.durationMinutes = "Duration must be at least 1 minute.";
  }

  // What the API said about a field counts until the person changes something.
  const shown = (field: string) =>
    (submitted ? errors[field] : undefined) ?? failure?.fields[field];
  const conflict = failure?.status === 409;

  const clearFailure = () => setFailure(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (Object.keys(errors).length > 0) return;

    const payload: BookAppointmentPayload =
      mode === "existing" && patient
        ? {
            patientId: patient.id,
            firstName: patient.firstName,
            lastName: patient.lastName,
            phone: patient.phone,
            doctorId,
            appointmentType: type,
            date,
            startTime: time,
            durationMinutes: minutes,
            notes: notes.trim() || undefined,
          }
        : {
            firstName: firstName.trim(),
            lastName: lastName.trim(),
            phone,
            email: email.trim() || undefined,
            age: age ? Number(age) : undefined,
            gender: gender || undefined,
            address: Object.values(addr).some((v) => v.trim())
              ? Object.fromEntries(
                  Object.entries(addr)
                    .filter(([, v]) => v.trim())
                    .map(([k, v]) => [k, v.trim()]),
                )
              : undefined,
            doctorId,
            appointmentType: type,
            date,
            startTime: time,
            durationMinutes: minutes,
            notes: notes.trim() || undefined,
          };

    setFailure(null);
    book.mutate(payload, {
      onSuccess: (appointment) => {
        const who =
          mode === "existing" && patient
            ? patientName(patient)
            : `${firstName.trim()} ${lastName.trim()}`;
        toast.success(
          `Booked ${who} for ${format(fromApi(appointment.startsAt, timeZone), "EEE d MMM, h:mm a")}`,
        );
        onBooked(fromApi(appointment.startsAt, timeZone));
        onOpenChange(false);
      },
      onError: (error) =>
        setFailure(parseApiError(error, "Couldn't book the appointment.")),
    });
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>New appointment</DialogTitle>
        <DialogDescription>
          Book a patient with a dentist. New patients are registered as part of
          the booking.
        </DialogDescription>
      </DialogHeader>

      {failure && Object.keys(failure.fields).length === 0 ? (
        <Alert variant="destructive">
          {conflict ? <AlertTitle>Time not available</AlertTitle> : null}
          <AlertDescription>{failure.message}</AlertDescription>
        </Alert>
      ) : null}

      {doctors.length === 0 ? (
        <Alert>
          <AlertDescription>
            There are no dentists in this clinic yet. Invite a dentist from
            Users before booking.
          </AlertDescription>
        </Alert>
      ) : null}

      {/* Patient */}
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <Label>Patient</Label>
          <Tabs
            value={mode}
            onValueChange={(v) => {
              setMode(v as "existing" | "new");
              clearFailure();
            }}
          >
            <TabsList>
              <TabsTrigger value="existing">Existing</TabsTrigger>
              <TabsTrigger value="new">New patient</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        {mode === "existing" ? (
          <div className="flex flex-col gap-1.5">
            <PatientPicker
              value={patient}
              onChange={(p) => {
                setPatient(p);
                clearFailure();
              }}
              onRegisterNew={() => setMode("new")}
              invalid={Boolean(shown("patientId"))}
            />
            <FieldError message={shown("patientId")} />
          </div>
        ) : (
          <div className="flex flex-col gap-3 animate-in fade-in-0 slide-in-from-top-1 duration-300 [animation-timing-function:var(--ease-apple)]">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="First name" htmlFor="pt-first" error={shown("firstName")}>
                <Input
                  id="pt-first"
                  autoFocus
                  autoComplete="off"
                  value={firstName}
                  aria-invalid={Boolean(shown("firstName")) || undefined}
                  onChange={(e) => setFirstName(e.target.value)}
                />
              </Field>
              <Field label="Last name" htmlFor="pt-last" error={shown("lastName")}>
                <Input
                  id="pt-last"
                  autoComplete="off"
                  value={lastName}
                  aria-invalid={Boolean(shown("lastName")) || undefined}
                  onChange={(e) => setLastName(e.target.value)}
                />
              </Field>
            </div>
            <Field label="Phone" htmlFor="pt-phone">
              <PhoneInput
                id="pt-phone"
                value={phone}
                defaultCountry="IN"
                error={shown("phone")}
                onChange={(value, meta) => {
                  setPhone(value);
                  setPhoneValid(meta.isValid);
                }}
              />
            </Field>
            <Field
              label="Email (optional)"
              htmlFor="pt-email"
              error={shown("email")}
            >
              <Input
                id="pt-email"
                type="email"
                autoComplete="off"
                value={email}
                aria-invalid={Boolean(shown("email")) || undefined}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Age" htmlFor="pt-age" error={shown("age")}>
                <Input
                  id="pt-age"
                  inputMode="numeric"
                  autoComplete="off"
                  value={age}
                  aria-invalid={Boolean(shown("age")) || undefined}
                  onChange={(e) => setAge(e.target.value.replace(/\D/g, ""))}
                />
              </Field>
              <Field label="Gender" error={shown("gender")}>
                <Select value={gender} onValueChange={setGender}>
                  <SelectTrigger
                    className="w-full"
                    aria-invalid={Boolean(shown("gender")) || undefined}
                  >
                    <SelectValue placeholder="Select" />
                  </SelectTrigger>
                  <SelectContent>
                    {GENDERS.map((g) => (
                      <SelectItem key={g} value={g}>
                        {g}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <fieldset className="flex flex-col gap-3">
              <legend className="mb-1.5 text-sm font-medium text-contrast-higher">
                Address (optional)
              </legend>
              <Input
                aria-label="Street address"
                placeholder="Street address"
                autoComplete="off"
                value={addr.line1}
                onChange={(e) => setAddr({ ...addr, line1: e.target.value })}
              />
              <div className="grid gap-3 sm:grid-cols-3">
                <Input
                  aria-label="City"
                  placeholder="City"
                  autoComplete="off"
                  value={addr.city}
                  onChange={(e) => setAddr({ ...addr, city: e.target.value })}
                />
                <Input
                  aria-label="State"
                  placeholder="State"
                  autoComplete="off"
                  value={addr.state}
                  onChange={(e) => setAddr({ ...addr, state: e.target.value })}
                />
                <Input
                  aria-label="Postal code"
                  placeholder="Postal code"
                  inputMode="numeric"
                  autoComplete="off"
                  value={addr.postalCode}
                  onChange={(e) => setAddr({ ...addr, postalCode: e.target.value })}
                />
              </div>
            </fieldset>
          </div>
        )}
      </section>

      {/* When and with whom */}
      <section className="grid gap-3 sm:grid-cols-2">
        <Field label="Dentist" error={shown("doctorId")} className="sm:col-span-2">
          <Select
            value={doctorId}
            onValueChange={(v) => {
              setDoctorId(v);
              clearFailure();
            }}
          >
            <SelectTrigger
              className="w-full"
              aria-invalid={Boolean(shown("doctorId")) || conflict || undefined}
            >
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

        <Field label="Date" error={shown("date")}>
          <DatePicker
            value={date}
            aria-invalid={Boolean(shown("date")) || conflict || undefined}
            onChange={(v) => {
              setDate(v);
              clearFailure();
            }}
          />
        </Field>
        <Field label="Start time" error={shown("startTime")}>
          <TimePicker
            value={time}
            minuteStep={5}
            aria-invalid={Boolean(shown("startTime")) || conflict || undefined}
            onChange={(v) => {
              setTime(v);
              clearFailure();
            }}
          />
        </Field>
      </section>

      <section className="flex flex-col gap-3">
        <Field label="Appointment type">
          <Select
            value={type}
            onValueChange={(v) => setType(v as AppointmentType)}
          >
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
          error={shown("durationMinutes")}
          invalid={Boolean(shown("durationMinutes")) || conflict}
          onChange={(v) => {
            setDuration(v);
            clearFailure();
          }}
        />
      </section>

      <Field label="Notes (optional)" htmlFor="appt-notes" error={shown("notes")}>
        <Textarea
          id="appt-notes"
          rows={2}
          placeholder="Anything the dentist should know"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </Field>

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          disabled={book.isPending}
          onClick={() => onOpenChange(false)}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={book.isPending || doctors.length === 0}>
          {book.isPending ? <Spinner className="text-white" /> : null}
          {book.isPending ? "Booking…" : "Book appointment"}
        </Button>
      </DialogFooter>
    </form>
  );
}
