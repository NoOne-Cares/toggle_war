import { BloodSugarType, EncounterStatus, Prisma, PrismaClient } from "@/generated/tenant-client";
import { getTenantDb } from "@/lib/tenant-db";
import { cache, cacheKeys } from "@/lib/cache";
import { AppError } from "@/middlewares/error-handler";
import { rethrowAsAppError } from "@/lib/prisma-errors";
import { DOCTOR_ROLE, DEFAULT_ADMIN_ROLE } from "@/modules/auth/roles.constants";
import { appointmentService } from "@/modules/appointments/appointment.service";
import { auditService } from "@/modules/audit/audit.service";

const CLINIC_ADMIN_ROLE = "Clinic Admin";
const RECEPTIONIST_ROLE = "Receptionist";
const STAFF_ROLE = "Staff";

// Finding/diagnosis catalogs: every write path below invalidates its key.
const CATALOG_TTL_SECONDS = 600;

// Same write-scoping shape as appointment.service.ts's restrictedDoctorId —
// viewing clinical data is org-wide, but a Doctor-only caller can only
// record against / manage their OWN encounters. Duplicated locally rather
// than imported since it's a private helper there, not a shared module yet.
const BROAD_CLINICAL_ACCESS_ROLES = [DEFAULT_ADMIN_ROLE, CLINIC_ADMIN_ROLE, RECEPTIONIST_ROLE, STAFF_ROLE];

export interface Viewer {
  userId: string;
  roles: string[];
}

function restrictedDoctorId(viewer?: Viewer): string | undefined {
  if (!viewer) return undefined;
  const hasBroadAccess = viewer.roles.some((role) => BROAD_CLINICAL_ACCESS_ROLES.includes(role));
  if (hasBroadAccess) return undefined;
  return viewer.roles.includes(DOCTOR_ROLE) ? viewer.userId : undefined;
}

const encounterSelect = {
  id: true,
  organizationId: true,
  patientId: true,
  doctorId: true,
  appointmentId: true,
  status: true,
  chiefComplaint: true,
  notes: true,
  startedAt: true,
  completedAt: true,
  bpSystolic: true,
  bpDiastolic: true,
  pulseRate: true,
  respiratoryRate: true,
  temperature: true,
  bloodSugar: true,
  bloodSugarType: true,
} satisfies Prisma.ClinicalEncounterSelect;

export interface VitalsInput {
  bpSystolic?: number | null;
  bpDiastolic?: number | null;
  pulseRate?: number | null;
  respiratoryRate?: number | null;
  temperature?: number | null;
  bloodSugar?: number | null;
  bloodSugarType?: BloodSugarType | null;
}

function vitalsData(input: VitalsInput) {
  return {
    bpSystolic: input.bpSystolic,
    bpDiastolic: input.bpDiastolic,
    pulseRate: input.pulseRate,
    respiratoryRate: input.respiratoryRate,
    temperature: input.temperature,
    bloodSugar: input.bloodSugar,
    bloodSugarType: input.bloodSugarType,
  };
}

async function assertDoctor(tenantDb: PrismaClient, organizationId: string, doctorId: string) {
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

interface StartEncounterInput extends VitalsInput {
  patientId: string;
  doctorId: string;
  appointmentId?: string;
  chiefComplaint?: string;
  notes?: string;
}

// Starting an encounter for an appointment also transitions that
// appointment to in_consultation through AppointmentService.updateStatus —
// the one shared status-transition path (see CLAUDE.md rule #5's booking
// equivalent) — rather than a second, parallel way to flip appointment
// status. This is what makes "patient checks in with the doctor" show up
// consistently in both the appointment queue and the clinical record.
async function startEncounter(organizationId: string, actor: Viewer, input: StartEncounterInput) {
  const tenantDb = await getTenantDb(organizationId);

  const patient = await tenantDb.patient.findFirst({
    where: { id: input.patientId, organizationId, deletedAt: null },
  });
  if (!patient) {
    throw new AppError("Patient not found in this organization", 404);
  }
  await assertDoctor(tenantDb, organizationId, input.doctorId);

  if (input.appointmentId) {
    const appointment = await tenantDb.appointment.findFirst({
      where: { id: input.appointmentId, organizationId, patientId: input.patientId, doctorId: input.doctorId },
    });
    if (!appointment) {
      throw new AppError("Appointment not found for this patient/doctor in this organization", 404);
    }
    await appointmentService
      .updateStatus(input.appointmentId, organizationId, "in_consultation", actor.userId, {
        userId: actor.userId,
        roles: actor.roles,
      })
      .catch((err) => {
        if (err instanceof AppError) {
          throw new AppError(`Cannot start encounter: ${err.message}`, err.statusCode);
        }
        throw err;
      });
  }

  return tenantDb.clinicalEncounter.create({
    data: {
      organizationId,
      patientId: input.patientId,
      doctorId: input.doctorId,
      appointmentId: input.appointmentId,
      chiefComplaint: input.chiefComplaint,
      notes: input.notes,
      ...vitalsData(input),
    },
    select: encounterSelect,
  });
}

interface ListEncounterFilters {
  patientId?: string;
  doctorId?: string;
  status?: EncounterStatus;
}

// Viewing is org-wide, same as appointments — see restrictedDoctorId above
// for why writes are narrower.
async function listEncounters(organizationId: string, filters: ListEncounterFilters = {}) {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.clinicalEncounter.findMany({
    where: {
      organizationId,
      ...(filters.patientId && { patientId: filters.patientId }),
      ...(filters.doctorId && { doctorId: filters.doctorId }),
      ...(filters.status && { status: filters.status }),
    },
    select: encounterSelect,
    orderBy: { startedAt: "desc" },
  });
}

async function findEncounterById(id: string, organizationId: string) {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.clinicalEncounter.findFirst({ where: { id, organizationId }, select: encounterSelect });
}

async function getEncounterOrThrow(tenantDb: PrismaClient, id: string, organizationId: string) {
  const encounter = await tenantDb.clinicalEncounter.findFirst({ where: { id, organizationId } });
  if (!encounter) {
    throw new AppError("Encounter not found", 404);
  }
  return encounter;
}

function assertCanWrite(encounter: { doctorId: string; status: EncounterStatus }, viewer?: Viewer) {
  const scopedDoctorId = restrictedDoctorId(viewer);
  if (scopedDoctorId && encounter.doctorId !== scopedDoctorId) {
    throw new AppError("You can only manage encounters assigned to you", 403);
  }
  if (encounter.status !== "in_progress") {
    throw new AppError(`Encounter is already ${encounter.status} and cannot be modified`, 400);
  }
}

interface UpdateEncounterInput extends VitalsInput {
  chiefComplaint?: string;
  notes?: string;
}

async function updateEncounter(id: string, organizationId: string, input: UpdateEncounterInput, viewer?: Viewer) {
  const tenantDb = await getTenantDb(organizationId);
  const encounter = await getEncounterOrThrow(tenantDb, id, organizationId);
  assertCanWrite(encounter, viewer);

  // Clearing the sugar reading clears its type too; a type alone needs a reading.
  const sugarCleared = input.bloodSugar === null;
  const finalSugar = input.bloodSugar !== undefined ? input.bloodSugar : encounter.bloodSugar;
  if (!sugarCleared && input.bloodSugarType != null && finalSugar === null) {
    throw new AppError("bloodSugarType requires bloodSugar", 400);
  }

  return tenantDb.clinicalEncounter.update({
    where: { id },
    data: {
      chiefComplaint: input.chiefComplaint,
      notes: input.notes,
      ...vitalsData(input),
      ...(sugarCleared && { bloodSugarType: null }),
    },
    select: encounterSelect,
  });
}

// Completing the encounter does NOT touch the linked appointment's status —
// unlike starting one (which flips the appointment to in_consultation),
// marking the visit's clinical documentation done is a doctor-side action,
// while marking the APPOINTMENT completed (checking the patient out, which
// also reflows the rest of that doctor's queue for the day) is front-desk
// work, done separately via PATCH /appointments/{id}/status — deliberately
// not cascaded from here.
async function completeEncounter(id: string, organizationId: string, actor: Viewer) {
  const tenantDb = await getTenantDb(organizationId);
  const encounter = await getEncounterOrThrow(tenantDb, id, organizationId);
  assertCanWrite(encounter, actor);

  const [completed] = await tenantDb.$transaction([
    tenantDb.clinicalEncounter.update({
      where: { id },
      data: { status: "completed", completedAt: new Date() },
      select: encounterSelect,
    }),
    auditService.record(tenantDb, {
      organizationId,
      actorId: actor.userId,
      action: "encounter.complete",
      entityType: "encounter",
      entityId: id,
      patientId: encounter.patientId,
    }),
  ]);
  return completed;
}

// Cancelling an encounter does NOT touch the linked appointment's status —
// it just means this documentation attempt doesn't count, independent of
// whatever actually happens with the visit's scheduling.
async function cancelEncounter(id: string, organizationId: string, viewer?: Viewer) {
  const tenantDb = await getTenantDb(organizationId);
  const encounter = await getEncounterOrThrow(tenantDb, id, organizationId);
  assertCanWrite(encounter, viewer);

  const [cancelled] = await tenantDb.$transaction([
    tenantDb.clinicalEncounter.update({
      where: { id },
      data: { status: "cancelled" },
      select: encounterSelect,
    }),
    auditService.record(tenantDb, {
      organizationId,
      action: "encounter.cancel",
      entityType: "encounter",
      entityId: id,
      patientId: encounter.patientId,
    }),
  ]);
  return cancelled;
}

const findingSelect = {
  id: true,
  organizationId: true,
  encounterId: true,
  patientId: true,
  toothNumber: true,
  surfaces: true,
  findingId: true,
  finding: true,
  recordedById: true,
  recordedAt: true,
} satisfies Prisma.ToothFindingSelect;

// Shared by the dedicated POST /findings/catalog endpoint (below) and
// recordFinding's saveToCatalog path — reuses an existing entry of the same
// name rather than erroring, so recording the same "not in the list"
// finding twice doesn't duplicate it.
async function ensureFindingCatalogEntry(
  tenantDb: PrismaClient,
  organizationId: string,
  categoryName: string,
  name: string,
) {
  const category = await tenantDb.findingCategory.upsert({
    where: { name: categoryName },
    update: {},
    create: { name: categoryName },
  });
  const entry = await tenantDb.finding.upsert({
    where: { organizationId_name: { organizationId, name } },
    update: {},
    create: { organizationId, categoryId: category.id, name },
  });
  await cache.del(cacheKeys.findingCatalog(organizationId));
  return entry;
}

interface RecordFindingInput {
  toothNumber: string;
  surfaces?: ("mesial" | "distal" | "occlusal" | "buccal" | "lingual" | "incisal" | "whole")[];
  // Optional catalog pick. `finding` is always required regardless — a
  // doctor can always just type one, catalog or not.
  findingId?: string;
  finding: string;
  // When true (and findingId wasn't given), `finding` is also promoted into
  // a reusable org catalog entry instead of staying a one-off value.
  saveToCatalog?: boolean;
  categoryName?: string;
}

async function recordFinding(encounterId: string, organizationId: string, input: RecordFindingInput, viewer: Viewer) {
  const tenantDb = await getTenantDb(organizationId);
  const encounter = await getEncounterOrThrow(tenantDb, encounterId, organizationId);
  assertCanWrite(encounter, viewer);

  let findingId = input.findingId;
  if (findingId) {
    const catalogEntry = await tenantDb.finding.findFirst({
      where: { id: findingId, OR: [{ organizationId }, { organizationId: null }] },
    });
    if (!catalogEntry) {
      throw new AppError("Finding not found in the catalog", 404);
    }
  } else if (input.saveToCatalog) {
    const created = await ensureFindingCatalogEntry(
      tenantDb,
      organizationId,
      input.categoryName ?? "Custom",
      input.finding,
    );
    findingId = created.id;
  }

  return tenantDb.toothFinding
    .create({
      data: {
        organizationId,
        encounterId,
        patientId: encounter.patientId,
        toothNumber: input.toothNumber,
        surfaces: input.surfaces,
        findingId,
        finding: input.finding,
        recordedById: viewer.userId,
      },
      select: findingSelect,
    })
    .catch(rethrowAsAppError);
}

async function listFindings(encounterId: string, organizationId: string) {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.toothFinding.findMany({
    where: { encounterId, organizationId },
    select: findingSelect,
    orderBy: { recordedAt: "asc" },
  });
}

// Finding catalog: the global system list (organizationId null) plus this
// org's own custom additions — same shape as the diagnosis/procedure
// catalogs below.
async function listFindingCatalog(organizationId: string) {
  return cache.getOrSet(cacheKeys.findingCatalog(organizationId), CATALOG_TTL_SECONDS, async () => {
    const tenantDb = await getTenantDb(organizationId);
    return tenantDb.finding.findMany({
      where: { OR: [{ organizationId }, { organizationId: null }], isActive: true },
      include: { category: true },
      orderBy: [{ category: { name: "asc" } }, { name: "asc" }],
    });
  });
}

interface CreateFindingCatalogInput {
  categoryName: string;
  name: string;
}

async function createFindingCatalogEntry(organizationId: string, input: CreateFindingCatalogInput) {
  const tenantDb = await getTenantDb(organizationId);

  const category = await tenantDb.findingCategory.upsert({
    where: { name: input.categoryName },
    update: {},
    create: { name: input.categoryName },
  });

  const entry = await tenantDb.finding
    .create({
      data: { organizationId, categoryId: category.id, name: input.name },
      include: { category: true },
    })
    .catch(rethrowAsAppError);
  await cache.del(cacheKeys.findingCatalog(organizationId));
  return entry;
}

const diagnosisRecordSelect = {
  id: true,
  organizationId: true,
  encounterId: true,
  findingId: true,
  patientId: true,
  toothNumber: true,
  surfaces: true,
  diagnosisId: true,
  customDiagnosis: true,
  notes: true,
  recordedById: true,
  recordedAt: true,
} satisfies Prisma.ToothDiagnosisSelect;

interface RecordDiagnosisInput {
  findingId?: string;
  toothNumber: string;
  surfaces?: ("mesial" | "distal" | "occlusal" | "buccal" | "lingual" | "incisal" | "whole")[];
  diagnosisId?: string;
  customDiagnosis?: string;
  // When customDiagnosis is used and this is true, it's also promoted into
  // a reusable org catalog entry (see ensureDiagnosisCatalogEntry below)
  // instead of staying a one-off value — "enter custom if not in the list"
  // without losing it for next time.
  saveToCatalog?: boolean;
  categoryName?: string;
  notes?: string;
}

// Shared by the dedicated POST /diagnoses/catalog endpoint
// (createDiagnosisCatalogEntry below) and recordDiagnosis's saveToCatalog
// path — reuses an existing entry of the same name rather than erroring, so
// recording the same "not in the list" diagnosis twice doesn't duplicate it.
async function ensureDiagnosisCatalogEntry(
  tenantDb: PrismaClient,
  organizationId: string,
  categoryName: string,
  name: string,
  code?: string,
) {
  const category = await tenantDb.diagnosisCategory.upsert({
    where: { name: categoryName },
    update: {},
    create: { name: categoryName },
  });
  const entry = await tenantDb.diagnosis.upsert({
    where: { organizationId_name: { organizationId, name } },
    update: {},
    create: { organizationId, categoryId: category.id, name, code },
  });
  await cache.del(cacheKeys.diagnosisCatalog(organizationId));
  return entry;
}

async function recordDiagnosis(
  encounterId: string,
  organizationId: string,
  input: RecordDiagnosisInput,
  viewer: Viewer,
) {
  const tenantDb = await getTenantDb(organizationId);
  const encounter = await getEncounterOrThrow(tenantDb, encounterId, organizationId);
  assertCanWrite(encounter, viewer);

  let diagnosisId = input.diagnosisId;
  if (diagnosisId) {
    const diagnosis = await tenantDb.diagnosis.findFirst({
      where: { id: diagnosisId, OR: [{ organizationId }, { organizationId: null }] },
    });
    if (!diagnosis) {
      throw new AppError("Diagnosis not found in the catalog", 404);
    }
  } else if (input.customDiagnosis && input.saveToCatalog) {
    const created = await ensureDiagnosisCatalogEntry(
      tenantDb,
      organizationId,
      input.categoryName ?? "Custom",
      input.customDiagnosis,
    );
    diagnosisId = created.id;
  }

  return tenantDb.toothDiagnosis
    .create({
      data: {
        organizationId,
        encounterId,
        findingId: input.findingId,
        patientId: encounter.patientId,
        toothNumber: input.toothNumber,
        surfaces: input.surfaces,
        diagnosisId,
        customDiagnosis: input.customDiagnosis,
        notes: input.notes,
        recordedById: viewer.userId,
      },
      select: diagnosisRecordSelect,
    })
    .catch(rethrowAsAppError);
}

async function listDiagnoses(encounterId: string, organizationId: string) {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.toothDiagnosis.findMany({
    where: { encounterId, organizationId },
    select: diagnosisRecordSelect,
    orderBy: { recordedAt: "asc" },
  });
}

// Full patient/tooth history across every encounter — used by the
// dental-chart module's "existing history" view (see
// dental-chart.service.ts), which merges this with chart entries and
// treatment plan items rather than duplicating a log of its own.
async function listFindingsForTooth(patientId: string, organizationId: string, toothNumber: string) {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.toothFinding.findMany({
    where: { patientId, organizationId, toothNumber },
    select: findingSelect,
    orderBy: { recordedAt: "asc" },
  });
}

async function listDiagnosesForTooth(patientId: string, organizationId: string, toothNumber: string) {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.toothDiagnosis.findMany({
    where: { patientId, organizationId, toothNumber },
    include: { diagnosis: true },
    orderBy: { recordedAt: "asc" },
  });
}

// Diagnosis catalog: the global system list (organizationId null) plus this
// org's own custom additions.
async function listDiagnosisCatalog(organizationId: string) {
  return cache.getOrSet(cacheKeys.diagnosisCatalog(organizationId), CATALOG_TTL_SECONDS, async () => {
    const tenantDb = await getTenantDb(organizationId);
    return tenantDb.diagnosis.findMany({
      where: { OR: [{ organizationId }, { organizationId: null }], isActive: true },
      include: { category: true },
      orderBy: [{ category: { name: "asc" } }, { name: "asc" }],
    });
  });
}

interface CreateDiagnosisCatalogInput {
  categoryName: string;
  name: string;
  code?: string;
}

async function createDiagnosisCatalogEntry(organizationId: string, input: CreateDiagnosisCatalogInput) {
  const tenantDb = await getTenantDb(organizationId);

  const category = await tenantDb.diagnosisCategory.upsert({
    where: { name: input.categoryName },
    update: {},
    create: { name: input.categoryName },
  });

  const entry = await tenantDb.diagnosis
    .create({
      data: { organizationId, categoryId: category.id, name: input.name, code: input.code },
      include: { category: true },
    })
    .catch(rethrowAsAppError);
  await cache.del(cacheKeys.diagnosisCatalog(organizationId));
  return entry;
}

// Read-only aggregates for the analytics module and the admin overview.
async function encounterCountsByDoctor(
  organizationId: string,
  range: { from: Date; to: Date },
  doctorId?: string,
): Promise<Map<string, number>> {
  const tenantDb = await getTenantDb(organizationId);
  const rows = await tenantDb.clinicalEncounter.groupBy({
    by: ["doctorId"],
    where: {
      organizationId,
      status: { not: "cancelled" },
      startedAt: { gte: range.from, lt: range.to },
      ...(doctorId && { doctorId }),
    },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.doctorId, r._count._all]));
}

async function countInProgressEncounters(organizationId: string, doctorId?: string) {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.clinicalEncounter.count({
    where: { organizationId, status: "in_progress", ...(doctorId && { doctorId }) },
  });
}

export const clinicalService = {
  startEncounter,
  listEncounters,
  findEncounterById,
  updateEncounter,
  completeEncounter,
  cancelEncounter,
  recordFinding,
  listFindings,
  listFindingCatalog,
  createFindingCatalogEntry,
  recordDiagnosis,
  listDiagnoses,
  listFindingsForTooth,
  listDiagnosesForTooth,
  listDiagnosisCatalog,
  createDiagnosisCatalogEntry,
  encounterCountsByDoctor,
  countInProgressEncounters,
};
