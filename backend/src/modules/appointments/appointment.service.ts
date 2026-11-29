import { AppointmentSource, AppointmentStatus, AppointmentType, Prisma, PrismaClient } from "@/generated/tenant-client";
import { getTenantDb } from "@/lib/tenant-db";
import { controlDb } from "@/lib/control-prisma";
import { cache, cacheKeys } from "@/lib/cache";
import { AppError } from "@/middlewares/error-handler";
import { rethrowAsAppError } from "@/lib/prisma-errors";
import { DOCTOR_ROLE, DEFAULT_ADMIN_ROLE } from "@/modules/auth/roles.constants";
import {
  combineDateAndTimeInTimezone,
  localCalendarDateOf,
  localHhMm,
  resolveRangeBounds,
} from "@/modules/appointments/appointment.util";
import { chooseSlot, recordBookingConflict, type SlotEngine } from "@/modules/appointments/smart-slots";
import { patientService, CreatePatientInput } from "@/modules/patients/patient.service";
import { PaginationOptions, paginationMeta, toSkipTake } from "@/lib/pagination";
import { BucketedRange, DateRange, bucketSql, inRangeSql, instantParam, uuidParam } from "@/lib/date-buckets";

const CLINIC_ADMIN_ROLE = "Clinic Admin";
const RECEPTIONIST_ROLE = "Receptionist";
const STAFF_ROLE = "Staff";

// Roles that can edit ANY appointment in the org (front desk, clinic ops,
// platform admin). Anyone who ISN'T also one of these, and who holds the
// Doctor role, can only edit (change the status of) their OWN appointments —
// they can still VIEW every appointment in the clinic, this restriction is
// write-only. Enforced here in the query layer, not just left to the UI.
const BROAD_APPOINTMENT_ACCESS_ROLES = [DEFAULT_ADMIN_ROLE, CLINIC_ADMIN_ROLE, RECEPTIONIST_ROLE, STAFF_ROLE];

const DEFAULT_APPOINTMENT_DURATION_MINUTES = 15;
const FALLBACK_OPENING_TIME = "08:00";
const FALLBACK_CLOSING_TIME = "20:00";
const FALLBACK_TIMEZONE = "UTC";
const ORG_SCHEDULE_TTL_SECONDS = 600;

// Organization lives in the control DB, not the tenant DB (see
// organization.service.ts) — this is the one place appointment scheduling
// reaches over to read it, for the two settings that drive every
// timezone-aware calculation in this file.
//
// Cached because every booking/reschedule reads it; organizationService
// .updateDetails (the only writer of these fields) invalidates it.
async function getOrgScheduleSettings(
  organizationId: string,
): Promise<{ timezone: string; openingTime: string; closingTime: string }> {
  return cache.getOrSet(cacheKeys.orgSchedule(organizationId), ORG_SCHEDULE_TTL_SECONDS, async () => {
    const organization = await controlDb.organization.findUnique({
      where: { id: organizationId },
      select: { timezone: true, openingTime: true, closingTime: true },
    });
    return {
      timezone: organization?.timezone ?? FALLBACK_TIMEZONE,
      openingTime: organization?.openingTime ?? FALLBACK_OPENING_TIME,
      closingTime: organization?.closingTime ?? FALLBACK_CLOSING_TIME,
    };
  });
}

export interface Viewer {
  userId: string;
  roles: string[];
}

// Returns the doctorId a caller is restricted to — for both viewing and
// editing appointments — or undefined if they can see/act on every
// appointment in the organization. A Doctor who doesn't also hold one of the
// broad-access roles only sees/edits their OWN appointments, never another
// doctor's, even within the same clinic. See CLAUDE.md rule #4 ("a doctor's
// data access is narrowed below their role").
function restrictedDoctorId(viewer?: Viewer): string | undefined {
  if (!viewer) return undefined;
  const hasBroadAccess = viewer.roles.some((role) => BROAD_APPOINTMENT_ACCESS_ROLES.includes(role));
  if (hasBroadAccess) return undefined;
  return viewer.roles.includes(DOCTOR_ROLE) ? viewer.userId : undefined;
}

// Every booking — staff UI, WhatsApp bot, or the public per-doctor booking
// link — goes through book() below. This is the single shared path required
// by CLAUDE.md: never implement a second way to insert into `appointments`.
export type BookingActor =
  | { channel: "staff"; userId: string; roles: string[] }
  | { channel: "whatsapp_bot" }
  | { channel: "booking_link" };

interface BookParams {
  organizationId: string;
  // Looked up when given; if it's absent or doesn't match a patient in this
  // organization, `patient` is used to create one instead (see book() below).
  patientId?: string;
  patient: CreatePatientInput;
  doctorId: string;
  appointmentType?: AppointmentType;
  // Calendar date the appointment is on. `startTime` (HH:MM) is optional —
  // see resolveStartsAt() below for what happens when it's omitted.
  date: Date;
  startTime?: string;
  durationMinutes?: number;
  notes?: string;
  actor: BookingActor;
}

const baseSelect = {
  id: true,
  organizationId: true,
  patientId: true,
  doctorId: true,
  appointmentType: true,
  status: true,
  startsAt: true,
  endsAt: true,
  source: true,
  bookedById: true,
  notes: true,
  createdAt: true,
} satisfies Prisma.AppointmentSelect;

// When no startTime is given, the slot engine picks one from the doctor's
// non-cancelled appointments that day. Which engine serves a clinic is a
// Flagsmith experiment (smart-slots.ts); v1 is the original queue-style
// behaviour, right after the doctor's last appointment.
async function resolveStartsAt(
  tenantDb: PrismaClient,
  organizationId: string,
  doctorId: string,
  date: Date,
  schedule: { timezone: string; openingTime: string; closingTime: string },
  durationMinutes: number,
): Promise<{ startsAt: Date; engine: SlotEngine }> {
  const { timezone } = schedule;
  const { from, to } = resolveRangeBounds(timezone, "day", date);

  const busy = await tenantDb.appointment.findMany({
    where: {
      organizationId,
      doctorId,
      startsAt: { gte: from, lt: to },
      status: { notIn: ["cancelled", "no_show"] },
    },
    select: { startsAt: true, endsAt: true },
  });

  const opening = combineDateAndTimeInTimezone(date, schedule.openingTime, timezone);
  let closing = combineDateAndTimeInTimezone(date, schedule.closingTime, timezone);
  // A clinic open past midnight closes on the next calendar day.
  if (closing <= opening) closing = new Date(closing.getTime() + 24 * 60 * 60_000);

  return chooseSlot(organizationId, { busy, opening, closing, durationMs: durationMinutes * 60_000, now: new Date() });
}

// Auto-fills `source` from who is actually filling in the booking, rather
// than trusting a client-supplied value: a Doctor booking their own slot,
// front-desk staff booking on a patient's behalf, or an unauthenticated
// channel (bot / public link) each get attributed correctly and consistently.
function deriveSource(actor: BookingActor): AppointmentSource {
  if (actor.channel === "whatsapp_bot") return "whatsapp_bot";
  if (actor.channel === "booking_link") return "booking_link";

  if (actor.roles.includes(DEFAULT_ADMIN_ROLE) || actor.roles.includes(CLINIC_ADMIN_ROLE)) return "admin";
  if (actor.roles.includes(DOCTOR_ROLE)) return "doctor";
  if (actor.roles.includes(RECEPTIONIST_ROLE)) return "receptionist";
  return "walk_in";
}

function isExclusionViolation(err: unknown): boolean {
  // Prisma has no dedicated error code for EXCLUDE constraints (only for
  // UNIQUE/FK): a violation isn't even a PrismaClientKnownRequestError,
  // it comes back as a PrismaClientUnknownRequestError with `code`/`meta`
  // both undefined — the only place the constraint name shows up is in the
  // raw Postgres error text inside `message`. Confirmed empirically against
  // a real conflicting INSERT rather than assumed from docs.
  if (
    !(err instanceof Prisma.PrismaClientKnownRequestError) &&
    !(err instanceof Prisma.PrismaClientUnknownRequestError)
  ) {
    return false;
  }
  return err.message.includes("appointments_no_double_booking");
}

async function book(params: BookParams) {
  const { organizationId, doctorId, appointmentType, date, startTime, notes, actor } = params;
  const tenantDb = await getTenantDb(organizationId);

  const doctor = await tenantDb.user.findFirst({
    where: { id: doctorId, organizationId, deletedAt: null },
    include: { userRoles: { include: { role: true } } },
  });
  if (!doctor) {
    throw new AppError("Doctor not found in this organization", 404);
  }
  if (!doctor.userRoles.some((ur) => ur.role.name === DOCTOR_ROLE)) {
    throw new AppError("Selected user does not hold the Doctor role", 400);
  }

  const bookedById = actor.channel === "staff" ? actor.userId : null;

  // patientId given AND it matches a patient in this organization: book
  // against that existing patient, ignoring the rest of `patient` (no
  // update-on-match — just reuse). Otherwise `patient` carries the (new or
  // walk-in) patient's details — create the record, attributed the same way
  // `bookedById` is, then book against it. Either way there's still exactly
  // one place appointments get created.
  const existingPatient = params.patientId
    ? await tenantDb.patient.findFirst({
        where: { id: params.patientId, organizationId, deletedAt: null },
      })
    : null;
  const patientId = existingPatient
    ? existingPatient.id
    : (
        await patientService.create(
          organizationId,
          bookedById,
          params.patient,
          actor.channel === "staff" ? "user" : actor.channel,
        )
      ).id;

  const schedule = await getOrgScheduleSettings(organizationId);
  const durationMinutes = params.durationMinutes ?? DEFAULT_APPOINTMENT_DURATION_MINUTES;
  const picked = startTime
    ? null
    : await resolveStartsAt(tenantDb, organizationId, doctorId, date, schedule, durationMinutes);
  const startsAt = picked?.startsAt ?? combineDateAndTimeInTimezone(date, startTime!, schedule.timezone);
  const endsAt = new Date(startsAt.getTime() + durationMinutes * 60_000);

  const source = deriveSource(actor);

  const appointment = await tenantDb.appointment
    .create({
      data: {
        organizationId,
        patientId,
        doctorId,
        appointmentType,
        startsAt,
        endsAt,
        source,
        bookedById,
        notes,
        statusHistory: {
          create: { toStatus: "requested", changedById: bookedById },
        },
      },
      select: baseSelect,
    })
    .catch((err) => {
      if (isExclusionViolation(err)) {
        // Only a slot the engine picked says anything about the engine.
        if (picked) recordBookingConflict(organizationId);
        throw new AppError("This doctor already has an appointment overlapping that time range", 409);
      }
      rethrowAsAppError(err);
    });

  return picked ? { ...appointment, slotEngine: picked.engine } : appointment;
}

// Resolves {timezone, anchor} for GET /appointments (range=day/week/month)
// and GET /appointments/today. An explicit `date` query param is a plain
// calendar date already (see appointment.util.ts) and is used as-is; the
// "defaults to now" case converts the real current instant into the org's
// LOCAL calendar date first, so "today" lines up with the clinic's actual
// calendar day rather than drifting against raw UTC.
async function resolveScheduleContext(
  organizationId: string,
  explicitDate?: Date,
): Promise<{ timezone: string; anchor: Date }> {
  const { timezone } = await getOrgScheduleSettings(organizationId);
  const anchor = explicitDate ?? localCalendarDateOf(new Date(), timezone);
  return { timezone, anchor };
}

interface ListFilters {
  doctorId?: string;
  patientId?: string;
  status?: AppointmentStatus;
  from?: Date;
  to?: Date;
}

// A restricted Doctor's own doctorId always wins over whatever `doctorId`
// filter they asked for — they can't widen their view by passing someone
// else's doctorId, they just get their own slice regardless.
function listWhere(organizationId: string, filters: ListFilters, viewer?: Viewer): Prisma.AppointmentWhereInput {
  const scopedDoctorId = restrictedDoctorId(viewer);
  const doctorId = scopedDoctorId ?? filters.doctorId;
  return {
    organizationId,
    ...(doctorId && { doctorId }),
    ...(filters.patientId && { patientId: filters.patientId }),
    ...(filters.status && { status: filters.status }),
    ...(filters.from || filters.to
      ? {
          startsAt: {
            ...(filters.from && { gte: filters.from }),
            ...(filters.to && { lte: filters.to }),
          },
        }
      : {}),
  };
}

// A Doctor (without a broad-access role) only ever sees their OWN
// appointments here, never another doctor's in the same clinic — see
// restrictedDoctorId above. Everyone else sees the whole org.
//
// Unpaginated — used by GET /appointments/today, which is deliberately a
// full single-day view (a receptionist needs the whole day's schedule at
// once, not paged), and internally wherever the full result set is needed.
async function findAllInOrg(organizationId: string, filters: ListFilters = {}, viewer?: Viewer) {
  const tenantDb = await getTenantDb(organizationId);

  return tenantDb.appointment.findMany({
    where: listWhere(organizationId, filters, viewer),
    select: baseSelect,
    orderBy: { startsAt: "asc" },
  });
}

// Paginated counterpart used by GET /appointments (the general list) — see
// findAllInOrg above for the unpaginated "today" version and the doctor
// view-scoping this shares with it.
async function findAllInOrgPaginated(
  organizationId: string,
  filters: ListFilters,
  pagination: PaginationOptions,
  viewer?: Viewer,
) {
  const tenantDb = await getTenantDb(organizationId);
  const where = listWhere(organizationId, filters, viewer);
  const { skip, take } = toSkipTake(pagination);

  const [data, total] = await tenantDb.$transaction([
    tenantDb.appointment.findMany({ where, select: baseSelect, orderBy: { startsAt: "asc" }, skip, take }),
    tenantDb.appointment.count({ where }),
  ]);

  return { data, meta: paginationMeta(pagination, total) };
}

// Same doctor view-scoping as findAllInOrg — a restricted Doctor looking up
// another doctor's appointment by id is denied rather than just filtered out
// of a list, same 403 style as updateStatus/reschedule below.
async function findById(id: string, organizationId: string, viewer?: Viewer) {
  const tenantDb = await getTenantDb(organizationId);
  const appointment = await tenantDb.appointment.findFirst({ where: { id, organizationId }, select: baseSelect });
  if (!appointment) return null;

  const scopedDoctorId = restrictedDoctorId(viewer);
  if (scopedDoctorId && appointment.doctorId !== scopedDoctorId) {
    throw new AppError("You can only view appointments assigned to you", 403);
  }
  return appointment;
}

const TERMINAL_STATUSES: AppointmentStatus[] = ["completed", "cancelled", "no_show"];

// Bulk-shifts every not-yet-terminal appointment queued after `after` for
// the same doctor, same organization, same calendar day, by `deltaSeconds`
// (positive = running late, negative = time saved) — one UPDATE for the
// whole rest of the queue, not a per-appointment loop. `startsAt`/`endsAt`
// move together so each shifted appointment keeps its own planned duration,
// just at its new position in the queue.
function shiftQueue(
  tx: Prisma.TransactionClient,
  params: { organizationId: string; doctorId: string; after: Date; deltaSeconds: number; timezone: string },
) {
  const { organizationId, doctorId, after, deltaSeconds, timezone } = params;
  const { from, to } = resolveRangeBounds(timezone, "day", localCalendarDateOf(after, timezone));

  return tx.$executeRaw`
    UPDATE "appointments"
    SET "starts_at" = "starts_at" + make_interval(secs => ${deltaSeconds}),
        "ends_at" = "ends_at" + make_interval(secs => ${deltaSeconds})
    WHERE "organization_id" = ${organizationId}::uuid
      AND "doctor_id" = ${doctorId}::uuid
      AND "starts_at" >= ${from}
      AND "starts_at" < ${to}
      AND "starts_at" > ${after}
      AND "status" NOT IN ('completed', 'cancelled', 'no_show')
  `;
}

// Statuses that close out an appointment's actual place in the queue "now"
// rather than at its originally planned endsAt — Completed (seen through to
// the end) and No Show (the doctor waited, the patient never turned up, so
// the slot is only actually occupied until whenever it's marked, not the
// full planned duration). Both reflow the rest of the day's queue by the
// ACTUAL-vs-planned delta via finishAndReflowQueue() below. Cancelled also
// reflows the queue, but differently — see cancelAndReflowQueue() further
// down: nothing was ever occupied, so it always frees the FULL planned
// duration, with no "now" involved.
const QUEUE_REFLOW_STATUSES: AppointmentStatus[] = ["completed", "no_show"];

// Marking an appointment Completed or No Show reflows the rest of that
// doctor's queue for the day: the actual time this one occupied (now - its
// startsAt) is compared against what was planned (its old endsAt - startsAt),
// and every later, still-active appointment for the same doctor/org/day
// shifts by the difference — forward if this one ran long, earlier if it
// finished (or was given up on) early. Already-completed/cancelled/no-show
// appointments are never touched.
async function finishAndReflowQueue(
  tenantDb: PrismaClient,
  appointment: { id: string; organizationId: string; doctorId: string; startsAt: Date; endsAt: Date; status: AppointmentStatus },
  toStatus: "completed" | "no_show",
  changedById: string,
  timezone: string,
) {
  const finishedAt = new Date();
  // Defensive: even with startsAt now genuinely timezone-aware, completing
  // an appointment that hasn't started yet (clock skew, marking a future
  // slot by mistake, etc.) would set endsAt before startsAt, which the DB's
  // time_range check rejects outright — turn that into a clean 400 instead.
  if (finishedAt < appointment.startsAt) {
    throw new AppError(`This appointment hasn't started yet and cannot be marked ${toStatus}`, 400);
  }
  const deltaSeconds = Math.round((finishedAt.getTime() - appointment.endsAt.getTime()) / 1000);

  const completeCurrent = (tx: Prisma.TransactionClient) =>
    tx.appointment.update({
      where: { id: appointment.id },
      data: {
        status: toStatus,
        endsAt: finishedAt,
        // status history is append-only — a new row per change, never an
        // UPDATE/DELETE of a past one (see CLAUDE.md).
        statusHistory: { create: { fromStatus: appointment.status, toStatus, changedById } },
      },
      select: baseSelect,
    });

  const shiftRest = (tx: Prisma.TransactionClient) =>
    shiftQueue(tx, {
      organizationId: appointment.organizationId,
      doctorId: appointment.doctorId,
      after: appointment.startsAt,
      deltaSeconds,
      timezone,
    });

  return tenantDb
    .$transaction(async (tx) => {
      if (deltaSeconds > 0) {
        // Running late would extend this appointment's endsAt past the next
        // one's still-unmoved startsAt — the doctor_id/time_range exclusion
        // constraint applies to 'completed'/'no_show' rows too, so make room
        // in the rest of the queue FIRST, then extend this one into it.
        await shiftRest(tx);
        return completeCurrent(tx);
      }
      if (deltaSeconds < 0) {
        // Finished (or given up on) early: shrink this appointment first,
        // then it's safe to pull the rest of the queue forward into the
        // time that freed up.
        const updated = await completeCurrent(tx);
        await shiftRest(tx);
        return updated;
      }
      return completeCurrent(tx);
    })
    .catch((err) => {
      if (isExclusionViolation(err)) {
        throw new AppError("Adjusting the day's queue created an overlapping appointment for this doctor", 409);
      }
      return rethrowAsAppError(err);
    });
}

// Cancelling frees the appointment's entire planned slot immediately —
// unlike Completed/No Show, nothing was ever actually used, so there's no
// "actual vs planned" delta to compute. Every later, still-active
// appointment for the same doctor/org/day shifts EARLIER by exactly the
// cancelled slot's own planned duration, closing the gap it leaves behind.
async function cancelAndReflowQueue(
  tenantDb: PrismaClient,
  appointment: { id: string; organizationId: string; doctorId: string; startsAt: Date; endsAt: Date; status: AppointmentStatus },
  changedById: string,
  timezone: string,
) {
  const plannedDurationSeconds = Math.round((appointment.endsAt.getTime() - appointment.startsAt.getTime()) / 1000);

  return tenantDb
    .$transaction(async (tx) => {
      // Cancelled rows are excluded from the doctor_id/time_range exclusion
      // constraint (see the migration), so the moment this UPDATE lands this
      // row no longer competes for its old slot — unlike finishAndReflowQueue,
      // there's no ordering hazard here; the shift below is safe either way.
      const updated = await tx.appointment.update({
        where: { id: appointment.id },
        data: {
          status: "cancelled",
          // status history is append-only — a new row per change, never an
          // UPDATE/DELETE of a past one (see CLAUDE.md).
          statusHistory: { create: { fromStatus: appointment.status, toStatus: "cancelled", changedById } },
        },
        select: baseSelect,
      });
      await shiftQueue(tx, {
        organizationId: appointment.organizationId,
        doctorId: appointment.doctorId,
        after: appointment.startsAt,
        deltaSeconds: -plannedDurationSeconds,
        timezone,
      });
      return updated;
    })
    .catch((err) => {
      if (isExclusionViolation(err)) {
        throw new AppError("Adjusting the day's queue created an overlapping appointment for this doctor", 409);
      }
      return rethrowAsAppError(err);
    });
}

// Marking an appointment In Consultation records the ACTUAL start time
// against `now` and adjusts accordingly:
//  - Started EARLY or exactly on time (now <= startsAt): startsAt moves up
//    to now, endsAt stays exactly where it was — the appointment's duration
//    simply extends by however early it started. Nothing else in the queue
//    is affected (this doctor just has more time for this patient now).
//  - Started LATE (now > startsAt): startsAt moves up to now AND endsAt
//    shifts by the same delay, preserving the originally planned duration —
//    then, same mechanism as completing/no-show, every later, still-active
//    appointment for the same doctor/org/day shifts later by that delay.
async function startConsultationAndReflow(
  tenantDb: PrismaClient,
  appointment: { id: string; organizationId: string; doctorId: string; startsAt: Date; endsAt: Date; status: AppointmentStatus },
  changedById: string,
  timezone: string,
) {
  const now = new Date();
  const deltaSeconds = Math.round((now.getTime() - appointment.startsAt.getTime()) / 1000);

  const startConsultation = (tx: Prisma.TransactionClient, endsAt: Date) =>
    tx.appointment.update({
      where: { id: appointment.id },
      data: {
        status: "in_consultation",
        startsAt: now,
        endsAt,
        // status history is append-only — a new row per change, never an
        // UPDATE/DELETE of a past one (see CLAUDE.md).
        statusHistory: { create: { fromStatus: appointment.status, toStatus: "in_consultation", changedById } },
      },
      select: baseSelect,
    });

  if (deltaSeconds <= 0) {
    // Early (or on-time) start — just record it; endsAt untouched means the
    // duration extends by exactly how early it started.
    return tenantDb
      .$transaction((tx) => startConsultation(tx, appointment.endsAt))
      .catch((err) => {
        if (isExclusionViolation(err)) {
          throw new AppError("This doctor already has an appointment overlapping that time range", 409);
        }
        return rethrowAsAppError(err);
      });
  }

  const newEndsAt = new Date(appointment.endsAt.getTime() + deltaSeconds * 1000);

  return tenantDb
    .$transaction(async (tx) => {
      // Running late pushes this appointment's endsAt later, which could
      // collide with the next one's still-unmoved startsAt — the exclusion
      // constraint applies here too, so make room in the rest of the queue
      // FIRST, then extend this one into it (same ordering reasoning as
      // finishAndReflowQueue).
      await shiftQueue(tx, {
        organizationId: appointment.organizationId,
        doctorId: appointment.doctorId,
        after: appointment.startsAt,
        deltaSeconds,
        timezone,
      });
      return startConsultation(tx, newEndsAt);
    })
    .catch((err) => {
      if (isExclusionViolation(err)) {
        throw new AppError("Adjusting the day's queue created an overlapping appointment for this doctor", 409);
      }
      return rethrowAsAppError(err);
    });
}

async function updateStatus(
  id: string,
  organizationId: string,
  toStatus: AppointmentStatus,
  changedById: string,
  viewer?: Viewer,
) {
  const tenantDb = await getTenantDb(organizationId);

  const appointment = await tenantDb.appointment.findFirst({ where: { id, organizationId } });
  if (!appointment) {
    throw new AppError("Appointment not found", 404);
  }

  const scopedDoctorId = restrictedDoctorId(viewer);
  if (scopedDoctorId && appointment.doctorId !== scopedDoctorId) {
    throw new AppError("You can only update appointments assigned to you", 403);
  }

  if (TERMINAL_STATUSES.includes(appointment.status)) {
    throw new AppError(`Appointment is already ${appointment.status} and cannot change status`, 400);
  }

  if (QUEUE_REFLOW_STATUSES.includes(toStatus) || toStatus === "cancelled" || toStatus === "in_consultation") {
    const { timezone } = await getOrgScheduleSettings(organizationId);
    if (QUEUE_REFLOW_STATUSES.includes(toStatus)) {
      return finishAndReflowQueue(tenantDb, appointment, toStatus as "completed" | "no_show", changedById, timezone);
    }
    if (toStatus === "in_consultation") {
      return startConsultationAndReflow(tenantDb, appointment, changedById, timezone);
    }
    return cancelAndReflowQueue(tenantDb, appointment, changedById, timezone);
  }

  const [updated] = await tenantDb
    .$transaction([
      tenantDb.appointment.update({ where: { id }, data: { status: toStatus }, select: baseSelect }),
      // status history is append-only — a new row per change, never an
      // UPDATE/DELETE of a past one (see CLAUDE.md).
      tenantDb.appointmentStatusHistory.create({
        data: { appointmentId: id, fromStatus: appointment.status, toStatus, changedById },
      }),
    ])
    .catch(rethrowAsAppError);

  return updated;
}

interface RescheduleChanges {
  doctorId?: string;
  appointmentType?: AppointmentType;
  date?: Date;
  startTime?: string;
  durationMinutes?: number;
  notes?: string;
}

// Reschedules an appointment in place — a new doctor, a new date/time, or
// both. Whichever of date/startTime isn't given is carried over from the
// current slot, and durationMinutes defaults to the current planned
// duration. This does NOT reflow the rest of either doctor's queue (that's
// only specified for cancellation) — the DB exclusion constraint is still
// the backstop against double-booking the new slot, surfaced as a 409.
async function reschedule(id: string, organizationId: string, changes: RescheduleChanges, viewer?: Viewer) {
  const tenantDb = await getTenantDb(organizationId);

  const appointment = await tenantDb.appointment.findFirst({ where: { id, organizationId } });
  if (!appointment) {
    throw new AppError("Appointment not found", 404);
  }

  const scopedDoctorId = restrictedDoctorId(viewer);
  if (scopedDoctorId && appointment.doctorId !== scopedDoctorId) {
    throw new AppError("You can only reschedule appointments assigned to you", 403);
  }

  if (TERMINAL_STATUSES.includes(appointment.status)) {
    throw new AppError(`Appointment is already ${appointment.status} and cannot be rescheduled`, 400);
  }

  const doctorId = changes.doctorId ?? appointment.doctorId;
  if (changes.doctorId) {
    const doctor = await tenantDb.user.findFirst({
      where: { id: doctorId, organizationId, deletedAt: null },
      include: { userRoles: { include: { role: true } } },
    });
    if (!doctor) {
      throw new AppError("Doctor not found in this organization", 404);
    }
    if (!doctor.userRoles.some((ur) => ur.role.name === DOCTOR_ROLE)) {
      throw new AppError("Selected user does not hold the Doctor role", 400);
    }
  }

  const { timezone } = await getOrgScheduleSettings(organizationId);
  const date = changes.date ?? localCalendarDateOf(appointment.startsAt, timezone);
  const startTime = changes.startTime ?? localHhMm(appointment.startsAt, timezone);
  const startsAt = combineDateAndTimeInTimezone(date, startTime, timezone);

  const currentDurationMinutes = Math.round((appointment.endsAt.getTime() - appointment.startsAt.getTime()) / 60_000);
  const durationMinutes = changes.durationMinutes ?? currentDurationMinutes;
  const endsAt = new Date(startsAt.getTime() + durationMinutes * 60_000);

  const updated = await tenantDb.appointment
    .update({
      where: { id },
      data: {
        doctorId,
        appointmentType: changes.appointmentType,
        startsAt,
        endsAt,
        notes: changes.notes,
      },
      select: baseSelect,
    })
    .catch((err) => {
      if (isExclusionViolation(err)) {
        throw new AppError("This doctor already has an appointment overlapping that time range", 409);
      }
      rethrowAsAppError(err);
    });

  return updated;
}

// =====================================================================
// Read-only aggregates for the analytics module (rule #11: it asks this
// module rather than querying `appointments` itself). Scoped by startsAt.
// =====================================================================

// Statuses that never occupied the doctor's chair.
const NOT_SEEN_SQL = Prisma.sql`('cancelled', 'no_show', 'rescheduled')`;

const COUNTABLE_COLUMNS = { status: "status", source: "source", appointmentType: "appointment_type" } as const;

function scopeSql(organizationId: string, range: DateRange, doctorId?: string): Prisma.Sql {
  return Prisma.sql`organization_id = ${uuidParam(organizationId)}
    AND ${inRangeSql("starts_at", range)}
    ${doctorId ? Prisma.sql`AND doctor_id = ${uuidParam(doctorId)}` : Prisma.empty}`;
}

async function countBy(
  organizationId: string,
  field: keyof typeof COUNTABLE_COLUMNS,
  range: DateRange,
  doctorId?: string,
): Promise<Record<string, number>> {
  const tenantDb = await getTenantDb(organizationId);
  const rows = await tenantDb.$queryRaw<{ key: string | null; count: number }[]>`
    SELECT ${Prisma.raw(COUNTABLE_COLUMNS[field])}::text AS key, count(*)::int AS count
    FROM appointments
    WHERE ${scopeSql(organizationId, range, doctorId)}
    GROUP BY 1`;
  return Object.fromEntries(rows.map((r) => [r.key ?? "unspecified", r.count]));
}

async function statusSeries(organizationId: string, period: BucketedRange, doctorId?: string) {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.$queryRaw<{ bucket: string; status: AppointmentStatus; count: number }[]>`
    SELECT ${bucketSql("starts_at", period.granularity, period.timezone)} AS bucket, status::text AS status, count(*)::int AS count
    FROM appointments
    WHERE ${scopeSql(organizationId, period, doctorId)}
    GROUP BY 1, 2`;
}

export interface DoctorAppointmentStats {
  doctorId: string;
  total: number;
  completed: number;
  noShow: number;
  cancelled: number;
  bookedMinutes: number;
  workingDays: number;
}

async function doctorStats(
  organizationId: string,
  range: DateRange,
  timezone: string,
  doctorId?: string,
): Promise<DoctorAppointmentStats[]> {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.$queryRaw<DoctorAppointmentStats[]>`
    SELECT doctor_id::text AS "doctorId",
      count(*)::int AS total,
      count(*) FILTER (WHERE status = 'completed')::int AS completed,
      count(*) FILTER (WHERE status = 'no_show')::int AS "noShow",
      count(*) FILTER (WHERE status = 'cancelled')::int AS cancelled,
      coalesce(sum(extract(epoch FROM ends_at - starts_at) / 60) FILTER (WHERE status NOT IN ${NOT_SEEN_SQL}), 0)::float8 AS "bookedMinutes",
      count(DISTINCT (starts_at AT TIME ZONE ${timezone})::date) FILTER (WHERE status NOT IN ${NOT_SEEN_SQL})::int AS "workingDays"
    FROM appointments
    WHERE ${scopeSql(organizationId, range, doctorId)}
    GROUP BY doctor_id`;
}

// Day-of-week (ISO, 1 = Monday) x local hour, for peak-hour charts.
async function heatmap(organizationId: string, range: DateRange, timezone: string, doctorId?: string) {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.$queryRaw<{ dayOfWeek: number; hour: number; count: number }[]>`
    SELECT extract(isodow FROM starts_at AT TIME ZONE ${timezone})::int AS "dayOfWeek",
      extract(hour FROM starts_at AT TIME ZONE ${timezone})::int AS hour,
      count(*)::int AS count
    FROM appointments
    WHERE ${scopeSql(organizationId, range, doctorId)} AND status NOT IN ('cancelled', 'rescheduled')
    GROUP BY 1, 2`;
}

// Distinct patients with a completed visit in range, and how many of them
// had already completed a visit before the range started.
async function visitingPatientStats(
  organizationId: string,
  range: DateRange,
  doctorId?: string,
): Promise<{ visiting: number; returning: number }> {
  const tenantDb = await getTenantDb(organizationId);
  const [row] = await tenantDb.$queryRaw<{ visiting: number; returning: number }[]>`
    WITH visiting AS (
      SELECT DISTINCT patient_id FROM appointments
      WHERE ${scopeSql(organizationId, range, doctorId)} AND status = 'completed'
    )
    SELECT count(*)::int AS visiting,
      count(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM appointments earlier
        WHERE earlier.organization_id = ${uuidParam(organizationId)}
          AND earlier.patient_id = visiting.patient_id
          AND earlier.status = 'completed'
          AND earlier.starts_at < ${instantParam(range.from)}
      ))::int AS returning
    FROM visiting`;
  return row ?? { visiting: 0, returning: 0 };
}

export const appointmentService = {
  book,
  findAllInOrg,
  findAllInOrgPaginated,
  findById,
  updateStatus,
  reschedule,
  resolveScheduleContext,
  getScheduleSettings: getOrgScheduleSettings,
  countBy,
  statusSeries,
  doctorStats,
  heatmap,
  visitingPatientStats,
};
