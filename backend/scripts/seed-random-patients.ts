import { getTenantDb } from "@/lib/tenant-db";
import { redis } from "@/lib/redis";
import { appointmentService } from "@/modules/appointments/appointment.service";
import { CreatePatientInput } from "@/modules/patients/patient.service";
import { controlDb } from "@/lib/control-prisma";
import { combineDateAndTimeInTimezone, localHhMm, resolveRangeBounds } from "@/modules/appointments/appointment.util";

// One-off dev/seed helper — NOT an API endpoint. Books `count` random
// patients against a single doctor, one after another, via the same
// AppointmentService.book() every other booking channel uses (staff UI,
// WhatsApp bot, public link) — see CLAUDE.md rule #5, never a second
// booking path. An explicit `startTime` is computed for every call (see
// nextSlotStart below) so each appointment lands `intervalMinutes` after
// the previous one's end, instead of book()'s default back-to-back
// (zero-gap) queue placement.
const DEFAULT_APPOINTMENT_DURATION_MINUTES = 15;
const FALLBACK_OPENING_TIME = "08:00";
const FALLBACK_TIMEZONE = "Asia/Kolkata";

const FIRST_NAMES = [
  "Aarav", "Vivaan", "Aditya", "Vihaan", "Arjun", "Sai", "Reyansh", "Krishna",
  "Ishaan", "Rohan", "Ananya", "Diya", "Saanvi", "Aadhya", "Kavya", "Myra",
  "Anika", "Riya", "Ira", "Prisha",
];
const LAST_NAMES = [
  "Sharma", "Verma", "Gupta", "Iyer", "Nair", "Reddy", "Patel", "Singh",
  "Mehta", "Kapoor", "Joshi", "Chopra", "Rao", "Pillai", "Desai",
];
const GENDERS = ["male", "female", "other"];
const CHANNELS = ["whatsapp", "sms", "email"] as const;
const ALLERGY_POOL = ["Penicillin", "Latex", "Ibuprofen", "Sulfa drugs", "Local anesthesia (lidocaine)"];
const MEDICATION_POOL = ["Metformin", "Amlodipine", "Atorvastatin", "Levothyroxine", "Losartan"];
const SOURCES = ["walk_in", "referral", "google", "campaign:instagram-sep"];
const CITIES = [
  { city: "Bengaluru", state: "Karnataka", pincode: "560001" },
  { city: "Mumbai", state: "Maharashtra", pincode: "400001" },
  { city: "Delhi", state: "Delhi", pincode: "110001" },
  { city: "Hyderabad", state: "Telangana", pincode: "500001" },
  { city: "Pune", state: "Maharashtra", pincode: "411001" },
];

function arg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const found = process.argv.find((a) => a.startsWith(prefix));
  return found?.slice(prefix.length);
}

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function pickSome<T>(arr: readonly T[], max: number): T[] {
  const n = Math.floor(Math.random() * (max + 1));
  return [...arr].sort(() => Math.random() - 0.5).slice(0, n);
}

function randomPhone(seedIndex: number): string {
  // Fixed prefix + a counter-derived suffix keeps numbers unique within a
  // single run without needing a DB round-trip to check for collisions.
  const suffix = (Date.now() % 100000).toString().padStart(5, "0");
  return `9${Math.floor(100000000 + Math.random() * 899999999).toString().slice(0, 8)}${seedIndex}${suffix}`.slice(0, 10);
}

function randomPatient(index: number): CreatePatientInput {
  const firstName = pick(FIRST_NAMES);
  const lastName = pick(LAST_NAMES);
  const location = pick(CITIES);

  return {
    firstName,
    lastName,
    age: 5 + Math.floor(Math.random() * 70),
    gender: pick(GENDERS),
    phone: randomPhone(index),
    email: `${firstName.toLowerCase()}.${lastName.toLowerCase()}${index}@example.com`,
    address: {
      line1: `${10 + index} MG Road`,
      city: location.city,
      state: location.state,
      pincode: location.pincode,
      country: "India",
    },
    emergencyContact: {
      name: `${pick(FIRST_NAMES)} ${lastName}`,
      relation: pick(["Spouse", "Parent", "Sibling", "Friend"]),
      phone: randomPhone(index + 100),
    },
    preferredChannel: pick(CHANNELS),
    allergies: pickSome(ALLERGY_POOL, 2),
    medications: pickSome(MEDICATION_POOL, 2),
    medicalHistory: { conditions: pickSome(["Diabetes", "Hypertension", "Asthma", "Thyroid disorder"], 2) },
    insuranceInfo: Math.random() > 0.5 ? { provider: "Star Health", policyNumber: `SH-${1000 + index}` } : undefined,
    tags: pickSome(["new-patient", "vip", "recall-due"], 1),
    source: pick(SOURCES),
  };
}

async function main() {
  const slug = arg("slug");
  const doctorId = arg("doctorId");
  const count = Number(arg("count") ?? "10");
  const dateArg = arg("date");
  const date = dateArg ? new Date(dateArg) : new Date();
  const intervalMinutes = Number(arg("intervalMinutes") ?? "15");

  if (!slug || !doctorId) {
    console.error(
      "Usage: npm run seed-random-patients -- --slug=<organization-slug> --doctorId=<doctor-user-id> [--count=10] [--date=YYYY-MM-DD] [--intervalMinutes=15]",
    );
    process.exit(1);
  }
  if (Number.isNaN(count) || count <= 0) {
    console.error("--count must be a positive number");
    process.exit(1);
  }
  if (Number.isNaN(intervalMinutes) || intervalMinutes < 0) {
    console.error("--intervalMinutes must be a non-negative number");
    process.exit(1);
  }

  const organization = await controlDb.organization.findUnique({ where: { slug } });
  if (!organization) {
    console.error(`No organization found with slug "${slug}"`);
    process.exit(1);
  }

  const timezone = organization.timezone ?? FALLBACK_TIMEZONE;
  const openingTime = organization.openingTime ?? FALLBACK_OPENING_TIME;

  // Start after the doctor's last appointment that day (if any), same as
  // book()'s own resolveStartsAt — this is what keeps a re-run of this
  // script from colliding with appointments already on the books.
  const tenantDb = await getTenantDb(organization.id);
  const { from, to } = resolveRangeBounds(timezone, "day", date);
  const lastAppointment = await tenantDb.appointment.findFirst({
    where: { organizationId: organization.id, doctorId, startsAt: { gte: from, lt: to }, status: { notIn: ["cancelled", "no_show"] } },
    orderBy: { endsAt: "desc" },
  });
  let cursor = lastAppointment ? lastAppointment.endsAt : combineDateAndTimeInTimezone(date, openingTime, timezone);

  console.log(
    `Booking ${count} random patients for org "${organization.name}" (${organization.id}), doctor ${doctorId}, ${intervalMinutes}-minute interval, starting at ${localHhMm(cursor, timezone)} ${timezone}...`,
  );

  for (let i = 0; i < count; i++) {
    const patient = randomPatient(i);
    const startTime = localHhMm(cursor, timezone);
    const appointment = await appointmentService.book({
      organizationId: organization.id,
      doctorId,
      patient,
      date,
      startTime,
      durationMinutes: DEFAULT_APPOINTMENT_DURATION_MINUTES,
      actor: { channel: "booking_link" },
    });
    console.log(
      `  [${i + 1}/${count}] ${patient.firstName} ${patient.lastName} (${patient.phone}) -> appointment ${appointment?.id} @ ${appointment?.startsAt.toISOString()}`,
    );

    cursor = new Date(appointment.endsAt.getTime() + intervalMinutes * 60_000);
  }

  console.log("Done.");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => {
    redis.disconnect();
    return controlDb.$disconnect();
  });
