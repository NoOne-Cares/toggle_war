import type { Appointment } from "@/features/appointments/api/appointments-api";
import { usePatientLookup } from "@/features/appointments/hooks/use-appointments";
import {
  doctorColorOf,
  patientName,
  type CalendarEvent,
} from "@/features/appointments/lib/appointments";
import { fromApi } from "@/features/appointments/lib/timezone";
import type { OrgUser } from "@/features/users/api/users-api";

/**
 * Appointments with the patient's name and the dentist's name and colour
 * resolved. Start and end come from the API's startsAt/endsAt, shown in the clinic's timezone.
 */
export function useCalendarEvents(
  list: Appointment[] | undefined,
  doctors: OrgUser[] | undefined,
  timeZone: string,
) {
  const patientOf = usePatientLookup((list ?? []).map((a) => a.patientId));
  const doctorById = new Map((doctors ?? []).map((d) => [d.id, d]));

  const events: CalendarEvent[] = (list ?? []).map((a) => {
    const doctor = doctorById.get(a.doctorId);
    return {
      ...a,
      start: fromApi(a.startsAt, timeZone),
      end: fromApi(a.endsAt, timeZone),
      color: doctorColorOf(doctor),
      patient: patientName(patientOf(a.patientId)),
      doctor: doctor?.displayName ?? "Dentist",
    };
  });

  return { events, patientOf };
}
