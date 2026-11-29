// A day of obviously fictional patients for the demo's "sample_day" variant.
// Booked through appointmentService.book(), the same path as every channel.
import { appointmentService } from "@/modules/appointments/appointment.service";
import { localHhMm } from "@/modules/appointments/appointment.util";

const SAMPLE_APPOINTMENTS = [
  { firstName: "Aarav", lastName: "Sample", age: 34, gender: "male", type: "consultation" },
  { firstName: "Diya", lastName: "Sample", age: 27, gender: "female", type: "cleaning" },
  { firstName: "Rohan", lastName: "Sample", age: 52, gender: "male", type: "root_canal" },
  { firstName: "Ananya", lastName: "Sample", age: 9, gender: "female", type: "filling" },
  { firstName: "Kavya", lastName: "Sample", age: 41, gender: "female", type: "implant" },
  { firstName: "Vihaan", lastName: "Sample", age: 63, gender: "male", type: "follow_up" },
] as const;

const SLOT_MINUTES = 30;
// The latest first slot that still keeps the whole list on the same day.
const LATEST_START = 23 * 60 - SLOT_MINUTES * (SAMPLE_APPOINTMENTS.length - 1);

/** Today's date in the clinic's timezone, as the Date appointment dates use. */
const todayIn = (timezone: string, now: Date) =>
  new Date(new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(now));

const hhmm = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** The next quarter hour, so a new visitor sees a day ahead rather than a late one. */
function firstSlot(timezone: string, now: Date): number {
  const [hours, minutes] = localHhMm(now, timezone).split(":").map(Number);
  return Math.min(Math.ceil((hours! * 60 + minutes! + 1) / 15) * 15, LATEST_START);
}

export async function seedSampleDay(organizationId: string, doctorId: string, timezone: string) {
  const now = new Date();
  const date = todayIn(timezone, now);
  const first = firstSlot(timezone, now);
  for (const [index, { type, ...patient }] of SAMPLE_APPOINTMENTS.entries()) {
    await appointmentService.book({
      organizationId,
      doctorId,
      patient: { ...patient, phone: `+9100000000${10 + index}`, tags: ["sample"] },
      appointmentType: type,
      date,
      startTime: hhmm(first + index * SLOT_MINUTES),
      durationMinutes: SLOT_MINUTES,
      actor: { channel: "booking_link" },
    });
  }
}
