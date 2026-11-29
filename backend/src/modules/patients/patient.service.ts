import { AuditActorType, Prisma } from "@/generated/tenant-client";
import { getTenantDb } from "@/lib/tenant-db";
import { AppError } from "@/middlewares/error-handler";
import { rethrowAsAppError } from "@/lib/prisma-errors";
import { PaginationOptions, paginationMeta, toSkipTake } from "@/lib/pagination";
import { DOCTOR_ROLE, DEFAULT_ADMIN_ROLE } from "@/modules/auth/roles.constants";
import { BucketedRange, DateRange, bucketSql, inRangeSql, uuidParam } from "@/lib/date-buckets";
import { auditService } from "@/modules/audit/audit.service";

const AUDITED_FIELDS = [
  "firstName",
  "lastName",
  "age",
  "gender",
  "phone",
  "email",
  "address",
  "emergencyContact",
  "preferredChannel",
  "allergies",
  "medications",
  "medicalHistory",
  "insuranceInfo",
  "referredByPatientId",
] as const;
// Recorded as "changed" only — free text / policy numbers stay out of the log.
const REDACTED_FIELDS = ["medicalHistory", "insuranceInfo"] as const;

const baseSelect = {
  id: true,
  organizationId: true,
  firstName: true,
  lastName: true,
  age: true,
  gender: true,
  phone: true,
  email: true,
  address: true,
  emergencyContact: true,
  preferredChannel: true,
  allergies: true,
  medications: true,
  medicalHistory: true,
  insuranceInfo: true,
  tags: true,
  source: true,
  referredByPatientId: true,
  registeredById: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.PatientSelect;

export type CreatePatientInput = Omit<Prisma.PatientUncheckedCreateInput, "organizationId" | "registeredById">;
type UpdatePatientInput = Partial<CreatePatientInput>;

// `registeredBy` records who actually filled in the form — auto-derived
// from the authenticated caller, never accepted from the client. This is
// what lets staff registrations, a doctor self-registering a walk-in, etc.
// all be attributed correctly without trusting the request body. Null for
// channels with no staff user behind them (WhatsApp bot, public booking
// link) — see AppointmentService.book(), which creates the patient inline
// when a booking arrives with patient details instead of a patientId.
async function create(
  organizationId: string,
  registeredById: string | null,
  input: CreatePatientInput,
  actorType: AuditActorType = "user",
) {
  const tenantDb = await getTenantDb(organizationId);

  if (input.referredByPatientId) {
    const referrer = await tenantDb.patient.findFirst({
      where: { id: input.referredByPatientId, organizationId, deletedAt: null },
    });
    if (!referrer) {
      throw new AppError("Referring patient not found in this organization", 400);
    }
  }

  const patient = await tenantDb
    .$transaction(async (tx) => {
      const created = await tx.patient.create({
        data: { ...input, organizationId, registeredById },
        select: baseSelect,
      });
      await auditService.record(tx, {
        organizationId,
        actorId: registeredById,
        actorType,
        action: "patient.create",
        entityType: "patient",
        entityId: created.id,
        patientId: created.id,
        metadata: { source: created.source },
      });
      return created;
    })
    .catch(rethrowAsAppError);

  return patient;
}

export interface Viewer {
  userId: string;
  roles: string[];
}

// A Doctor who does NOT also hold the Org Admin role only ever sees patients
// they've actually had an appointment with, never the whole org's list — see
// CLAUDE.md rule #4 ("a doctor's data access is narrowed below their role").
// A Doctor who is also an Org Admin (or any non-Doctor caller) is unrestricted,
// same as findAllByDoctor's admin-only route below.
function restrictedDoctorId(viewer?: Viewer): string | undefined {
  if (!viewer) return undefined;
  if (viewer.roles.includes(DEFAULT_ADMIN_ROLE)) return undefined;
  return viewer.roles.includes(DOCTOR_ROLE) ? viewer.userId : undefined;
}

async function findAllInOrg(organizationId: string, pagination: PaginationOptions, search?: string, viewer?: Viewer) {
  const tenantDb = await getTenantDb(organizationId);
  const scopedDoctorId = restrictedDoctorId(viewer);
  const where: Prisma.PatientWhereInput = {
    organizationId,
    deletedAt: null,
    ...(scopedDoctorId && { appointments: { some: { doctorId: scopedDoctorId } } }),
    ...(search && {
      OR: [
        { firstName: { contains: search, mode: "insensitive" } },
        { lastName: { contains: search, mode: "insensitive" } },
        { phone: { contains: search, mode: "insensitive" } },
      ],
    }),
  };
  const { skip, take } = toSkipTake(pagination);

  const [data, total] = await tenantDb.$transaction([
    tenantDb.patient.findMany({ where, select: baseSelect, orderBy: { createdAt: "desc" }, skip, take }),
    tenantDb.patient.count({ where }),
  ]);

  return { data, meta: paginationMeta(pagination, total) };
}

// Admin-only: every patient the given doctor has at least one appointment
// with in this organization — see CLAUDE.md rule #4 (a Doctor's own access
// is narrowed to their own patients elsewhere; this is the admin-facing
// "look up one doctor's patients" view, not a relaxation of that rule).
async function findAllByDoctor(organizationId: string, doctorId: string, pagination: PaginationOptions) {
  const tenantDb = await getTenantDb(organizationId);

  const doctor = await tenantDb.user.findFirst({ where: { id: doctorId, organizationId, deletedAt: null } });
  if (!doctor) {
    throw new AppError("Doctor not found in this organization", 404);
  }

  const where: Prisma.PatientWhereInput = {
    organizationId,
    deletedAt: null,
    appointments: { some: { doctorId } },
  };
  const { skip, take } = toSkipTake(pagination);

  const [data, total] = await tenantDb.$transaction([
    tenantDb.patient.findMany({ where, select: baseSelect, orderBy: { createdAt: "desc" }, skip, take }),
    tenantDb.patient.count({ where }),
  ]);

  return { data, meta: paginationMeta(pagination, total) };
}

// A restricted Doctor (see restrictedDoctorId above) looking up or updating a
// patient they've never had an appointment with gets the same "not found" as
// a patient that doesn't exist at all — never a 403 that would confirm the
// patient exists in this org, same reasoning as appointment scoping but
// applied at read time rather than surfaced as a distinct error.
function scopedWhere(id: string, organizationId: string, viewer?: Viewer): Prisma.PatientWhereInput {
  const scopedDoctorId = restrictedDoctorId(viewer);
  return {
    id,
    organizationId,
    deletedAt: null,
    ...(scopedDoctorId && { appointments: { some: { doctorId: scopedDoctorId } } }),
  };
}

async function findById(id: string, organizationId: string, viewer?: Viewer) {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.patient.findFirst({
    where: scopedWhere(id, organizationId, viewer),
    select: baseSelect,
  });
}

async function update(id: string, organizationId: string, input: UpdatePatientInput, viewer?: Viewer) {
  const tenantDb = await getTenantDb(organizationId);

  const existing = await tenantDb.patient.findFirst({ where: scopedWhere(id, organizationId, viewer) });
  if (!existing) {
    throw new AppError("Patient not found", 404);
  }

  const changes = auditService.diff(existing, input as Partial<typeof existing>, AUDITED_FIELDS, REDACTED_FIELDS);

  return tenantDb
    .$transaction(async (tx) => {
      const updated = await tx.patient.update({ where: { id }, data: input, select: baseSelect });
      if (changes) {
        await auditService.record(tx, {
          organizationId,
          action: "patient.update",
          entityType: "patient",
          entityId: id,
          patientId: id,
          changes,
        });
      }
      return updated;
    })
    .catch(rethrowAsAppError);
}

// =====================================================================
// Read-only aggregates for the analytics module. A doctor's patients are
// those with at least one appointment with them (same rule as findAllInOrg).
// =====================================================================

const AGE_BANDS: { label: string; max: number }[] = [
  { label: "0-12", max: 12 },
  { label: "13-17", max: 17 },
  { label: "18-30", max: 30 },
  { label: "31-45", max: 45 },
  { label: "46-60", max: 60 },
  { label: "60+", max: Infinity },
];

function registeredWithin(organizationId: string, range: DateRange, doctorId?: string): Prisma.PatientWhereInput {
  return {
    organizationId,
    deletedAt: null,
    createdAt: { gte: range.from, lt: range.to },
    ...(doctorId && { appointments: { some: { doctorId } } }),
  };
}

function normalizedLabel(value: string | null): string {
  const trimmed = value?.trim().toLowerCase();
  return trimmed ? trimmed : "unspecified";
}

async function countNew(organizationId: string, range: DateRange, doctorId?: string) {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.patient.count({ where: registeredWithin(organizationId, range, doctorId) });
}

async function newPatientStats(organizationId: string, range: DateRange, doctorId?: string) {
  const tenantDb = await getTenantDb(organizationId);
  const where = registeredWithin(organizationId, range, doctorId);

  const convertedWhere: Prisma.PatientWhereInput = {
    AND: [where, { appointments: { some: { status: "completed", ...(doctorId && { doctorId }) } } }],
  };

  const [total, sources, convertedSources, genders, ages, referrers] = await Promise.all([
    tenantDb.patient.count({ where }),
    tenantDb.patient.groupBy({ by: ["source"], where, _count: { _all: true } }),
    tenantDb.patient.groupBy({ by: ["source"], where: convertedWhere, _count: { _all: true } }),
    tenantDb.patient.groupBy({ by: ["gender"], where, _count: { _all: true } }),
    tenantDb.patient.groupBy({ by: ["age"], where, _count: { _all: true } }),
    tenantDb.patient.groupBy({
      by: ["referredByPatientId"],
      where: { ...where, referredByPatientId: { not: null } },
      _count: { referredByPatientId: true },
      orderBy: { _count: { referredByPatientId: "desc" } },
      take: 5,
    }),
  ]);

  const tally = (pairs: [string, number][]) =>
    pairs.reduce<Record<string, number>>((acc, [key, count]) => ({ ...acc, [key]: (acc[key] ?? 0) + count }), {});

  const referrerNames = await namesByIds(
    organizationId,
    referrers.map((r) => r.referredByPatientId!),
  );

  const convertedBySource = tally(convertedSources.map((r) => [normalizedLabel(r.source), r._count._all]));
  const patientsBySource = tally(sources.map((r) => [normalizedLabel(r.source), r._count._all]));

  return {
    total,
    converted: Object.values(convertedBySource).reduce((sum, count) => sum + count, 0),
    bySource: Object.entries(patientsBySource).map(([source, patients]) => ({
      source,
      patients,
      converted: convertedBySource[source] ?? 0,
    })),
    byGender: tally(genders.map((r) => [normalizedLabel(r.gender), r._count._all])),
    byAgeBand: tally(
      ages.map((r) => [r.age === null ? "unknown" : AGE_BANDS.find((band) => r.age! <= band.max)!.label, r._count._all]),
    ),
    topReferrers: referrers.map((r) => ({
      patient: referrerNames.get(r.referredByPatientId!) ?? { id: r.referredByPatientId!, firstName: "", lastName: "" },
      referrals: r._count.referredByPatientId,
    })),
  };
}

async function newPatientSeries(organizationId: string, period: BucketedRange, doctorId?: string) {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.$queryRaw<{ bucket: string; count: number }[]>`
    SELECT ${bucketSql("p.created_at", period.granularity, period.timezone, true)} AS bucket, count(*)::int AS count
    FROM patients p
    WHERE p.organization_id = ${uuidParam(organizationId)}
      AND p.deleted_at IS NULL
      AND ${inRangeSql("p.created_at", period, true)}
      ${
        doctorId
          ? Prisma.sql`AND EXISTS (SELECT 1 FROM appointments a WHERE a.patient_id = p.id AND a.doctor_id = ${uuidParam(doctorId)})`
          : Prisma.empty
      }
    GROUP BY 1`;
}

export interface PatientRef {
  id: string;
  firstName: string;
  lastName: string;
  phone?: string;
}

// Includes soft-deleted patients so historical figures still get a name.
async function namesByIds(organizationId: string, ids: string[]): Promise<Map<string, PatientRef>> {
  if (ids.length === 0) return new Map();
  const tenantDb = await getTenantDb(organizationId);
  const patients = await tenantDb.patient.findMany({
    where: { organizationId, id: { in: [...new Set(ids)] } },
    select: { id: true, firstName: true, lastName: true, phone: true },
  });
  return new Map(patients.map((p) => [p.id, p]));
}

export const patientService = {
  create,
  findAllInOrg,
  findAllByDoctor,
  findById,
  update,
  countNew,
  newPatientStats,
  newPatientSeries,
  namesByIds,
};
