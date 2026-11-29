import { z } from "zod";
import { createPatientSchema } from "@/modules/patients/patient.validation";

export const APPOINTMENT_TYPES = [
  "consultation",
  "cleaning",
  "filling",
  "root_canal",
  "extraction",
  "whitening",
  "orthodontics",
  "implant",
  "surgery",
  "follow_up",
  "emergency",
  "other",
] as const;

const HH_MM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

// `source` and `bookedById` are never accepted here — AppointmentService.book()
// derives both from the authenticated caller (or the unauthenticated
// WhatsApp bot / booking-link channel), never from the request body. This is
// what keeps every booking channel funneled through one attribution rule.
//
// `startTime` and `durationMinutes` are optional — when omitted,
// AppointmentService.book() auto-schedules: the slot engine picks the
// start time (v1: the end of the doctor's last appointment that day, or the
// clinic's opening time; v2, per Flagsmith experiment: the earliest free gap
// from now to closing, see smart-slots.ts); duration defaults to 15 minutes.
//
// The patient's full details (same shape as POST /patients) travel
// alongside the appointment fields, plus an optional `patientId`.
// AppointmentService.book() looks `patientId` up when given; if it's
// omitted, or doesn't match a patient in this organization, the patient
// details here are used to create one instead — it's still the only code
// path that inserts into `appointments`, it just creates the patient record
// first when needed.
export const bookAppointmentSchema = z
  .object({
    patientId: z.string().uuid().optional(),
    doctorId: z.string().uuid(),
    appointmentType: z.enum(APPOINTMENT_TYPES).optional(),
    date: z.coerce.date(),
    startTime: z.string().regex(HH_MM_REGEX, "startTime must be in HH:MM 24h format").optional(),
    durationMinutes: z.number().int().positive().optional(),
    notes: z.string().optional(),
  })
  .merge(createPatientSchema);

// PATCH /appointments/{id} — reschedule: move to a different doctor and/or
// time. All fields optional (at least one required) since a reschedule
// might only change the time, only the doctor, or both. Whichever of
// date/startTime isn't given is carried over from the appointment's current
// slot — see AppointmentService.reschedule().
export const rescheduleAppointmentSchema = z
  .object({
    doctorId: z.string().uuid().optional(),
    appointmentType: z.enum(APPOINTMENT_TYPES).optional(),
    date: z.coerce.date().optional(),
    startTime: z.string().regex(HH_MM_REGEX, "startTime must be in HH:MM 24h format").optional(),
    durationMinutes: z.number().int().positive().optional(),
    notes: z.string().optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: "At least one field must be provided",
  });

export const updateAppointmentStatusSchema = z.object({
  status: z.enum([
    "requested",
    "confirmed",
    "checked_in",
    "in_consultation",
    "completed",
    "cancelled",
    "no_show",
    "rescheduled",
  ]),
});

export const listAppointmentsQuerySchema = z.object({
  doctorId: z.string().uuid().optional(),
  patientId: z.string().uuid().optional(),
  status: z.string().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  // Convenience alternative to from/to: a doctor's day/week/month schedule,
  // anchored on `date` (defaults to now). If both are given, range wins.
  range: z.enum(["day", "week", "month"]).optional(),
  date: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const todayAppointmentsQuerySchema = z.object({
  doctorId: z.string().uuid().optional(),
});
