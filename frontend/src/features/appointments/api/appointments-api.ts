import { api } from "@/lib/axios";
import { fetchAllPages } from "@/lib/pagination";

export const APPOINTMENT_STATUSES = [
  "requested",
  "confirmed",
  "checked_in",
  "in_consultation",
  "completed",
  "cancelled",
  "no_show",
  "rescheduled",
] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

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
export type AppointmentType = (typeof APPOINTMENT_TYPES)[number];

export type CalendarRange = "day" | "week" | "month";

export type Appointment = {
  id: string;
  organizationId: string;
  patientId: string;
  doctorId: string;
  appointmentType: AppointmentType;
  status: AppointmentStatus;
  /** ISO date-times. The calendar sizes a block from these, never from an assumed length. */
  startsAt: string;
  endsAt: string;
  source: string;
  bookedById: string | null;
  notes: string | null;
  createdAt: string;
};

/** POST /appointments: the patient details plus the appointment, in one flat body. */
export type BookAppointmentPayload = {
  /** Book against this patient; without it a new patient is created from the fields below. */
  patientId?: string;
  firstName: string;
  lastName: string;
  phone: string;
  email?: string;
  age?: number;
  gender?: string;
  /** Free-form object on the Patient; only used when a new patient is created. */
  address?: Record<string, string>;
  doctorId: string;
  appointmentType: AppointmentType;
  /** yyyy-MM-dd */
  date: string;
  /** 24h HH:MM. Left out, the API books right after the dentist's last appointment that day. */
  startTime?: string;
  /** Minutes; the API takes 15 when left out. */
  durationMinutes?: number;
  notes?: string;
};

/** PATCH /appointments/{id}: change the dentist and/or the slot. At least one field. */
export type ReschedulePatch = Partial<{
  doctorId: string;
  appointmentType: AppointmentType;
  /** yyyy-MM-dd */
  date: string;
  /** 24h HH:MM */
  startTime: string;
  durationMinutes: number;
  notes: string;
}>;

export const appointmentsApi = {
  /**
   * GET /appointments, a `range` window anchored on `date` (a yyyy-MM-dd
   * calendar day in the clinic's timezone). The endpoint is paginated, so every
   * page is fetched: a calendar must show the whole window.
   */
  list: (params: { range: CalendarRange; date: string }) =>
    fetchAllPages<Appointment>("/appointments", params),

  /** GET /appointments/today: the front-desk queue, ordered by start time. */
  today: () =>
    api
      .get<{ data: Appointment[] }>("/appointments/today")
      .then((res) => res.data.data),

  book: (payload: BookAppointmentPayload) =>
    api
      .post<{ data: Appointment }>("/appointments", payload)
      .then((res) => res.data.data),

  /**
   * PATCH /appointments/{id}. Whichever of date/startTime is left out carries over,
   * and the duration stays as it was unless given.
   */
  reschedule: (id: string, patch: ReschedulePatch) =>
    api
      .patch<{ data: Appointment }>(`/appointments/${id}`, patch)
      .then((res) => res.data.data),

  /**
   * DELETE /appointments/{id}: a soft cancel. The dentist's later appointments
   * that day move earlier to close the gap.
   */
  cancel: (id: string) =>
    api.delete(`/appointments/${id}`).then(() => undefined),

  /** PATCH /appointments/{id}/status. Completed, cancelled and no_show are terminal. */
  updateStatus: (id: string, status: AppointmentStatus) =>
    api
      .patch<{ data: Appointment }>(`/appointments/${id}/status`, { status })
      .then((res) => res.data.data),
};
