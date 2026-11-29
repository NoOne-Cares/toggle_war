import { LabCasePriority, LabCaseStatus, LabTreatmentType, PaymentMethod, PaymentType, Prisma } from "@/generated/tenant-client";
import { getTenantDb } from "@/lib/tenant-db";
import { cache, cacheKeys } from "@/lib/cache";
import { AppError } from "@/middlewares/error-handler";
import { rethrowAsAppError } from "@/lib/prisma-errors";
import { auditService } from "@/modules/audit/audit.service";
import { PaginationOptions, paginationMeta, toSkipTake } from "@/lib/pagination";
import { DOCTOR_ROLE, DEFAULT_ADMIN_ROLE } from "@/modules/auth/roles.constants";
import { patientService } from "@/modules/patients/patient.service";
import { treatmentService } from "@/modules/treatment/treatment.service";
import { FORM_BY_TREATMENT, validateSpecifications } from "@/modules/lab/lab.specs";
import { BucketedRange, DateRange, bucketSql, inRangeSql, uuidParam } from "@/lib/date-buckets";

const CLINIC_ADMIN_ROLE = "Clinic Admin";
const RECEPTIONIST_ROLE = "Receptionist";
const STAFF_ROLE = "Staff";

// Lab items / labs catalogs: every create/update below invalidates its key.
const CATALOG_TTL_SECONDS = 600;

// Same read-scoping shape as clinical.service.ts: front-desk / admin roles
// see every lab case in the org (they're the ones chasing labs and handing
// work to patients), but a Doctor-only caller sees ONLY their own cases —
// CLAUDE.md rule #4. Duplicated locally rather than imported since it's a
// private helper there, not a shared module yet.
const BROAD_READ_ROLES = [DEFAULT_ADMIN_ROLE, CLINIC_ADMIN_ROLE, RECEPTIONIST_ROLE, STAFF_ROLE];

export interface Viewer {
  userId: string;
  roles: string[];
}

function restrictedDoctorId(viewer: Viewer): string | undefined {
  if (viewer.roles.some((role) => BROAD_READ_ROLES.includes(role))) return undefined;
  return viewer.roles.includes(DOCTOR_ROLE) ? viewer.userId : undefined;
}

function isOrgAdmin(viewer: Viewer): boolean {
  return viewer.roles.includes(DEFAULT_ADMIN_ROLE);
}

// A case's own doctor or an Org Admin may change it; anyone else who can
// merely read it (receptionist/staff) gets a 403.
function assertCanModify(viewer: Viewer, labCase: { doctorId: string }) {
  if (!isOrgAdmin(viewer) && labCase.doctorId !== viewer.userId) {
    throw new AppError("Only the case's doctor or an Org Admin can change this lab case", 403);
  }
}

// =====================================================================
// Catalog: lab items (Org Admin managed)
// =====================================================================

interface ListLabItemFilters {
  treatmentType?: LabTreatmentType;
  includeInactive?: boolean;
}

// The org's whole item list is cached once and filtered in memory, so one
// key covers every filter combination and one del() invalidates them all.
async function listItems(organizationId: string, filters: ListLabItemFilters = {}) {
  const items = await cache.getOrSet(cacheKeys.labItems(organizationId), CATALOG_TTL_SECONDS, async () => {
    const tenantDb = await getTenantDb(organizationId);
    return tenantDb.labItem.findMany({
      where: { organizationId },
      orderBy: [{ treatmentType: "asc" }, { name: "asc" }],
    });
  });
  return items.filter(
    (item) =>
      (!filters.treatmentType || item.treatmentType === filters.treatmentType) &&
      (filters.includeInactive || item.isActive),
  );
}

interface CreateLabItemInput {
  treatmentType: LabTreatmentType;
  name: string;
  basePrice?: number;
}

async function createItem(organizationId: string, input: CreateLabItemInput) {
  const tenantDb = await getTenantDb(organizationId);
  const item = await tenantDb.labItem.create({ data: { organizationId, ...input } }).catch(rethrowAsAppError);
  await cache.del(cacheKeys.labItems(organizationId));
  return item;
}

interface UpdateLabItemInput {
  treatmentType?: LabTreatmentType;
  name?: string;
  basePrice?: number | null;
  isActive?: boolean;
}

// Changing basePrice never touches existing cases — each case keeps the
// itemBasePrice snapshot it was created with.
async function updateItem(id: string, organizationId: string, input: UpdateLabItemInput) {
  const tenantDb = await getTenantDb(organizationId);
  const existing = await tenantDb.labItem.findFirst({ where: { id, organizationId } });
  if (!existing) {
    throw new AppError("Lab item not found", 404);
  }
  const item = await tenantDb.labItem.update({ where: { id }, data: input }).catch(rethrowAsAppError);
  await cache.del(cacheKeys.labItems(organizationId));
  return item;
}

// =====================================================================
// Catalog: labs (Org Admin managed)
// =====================================================================

async function listLabs(organizationId: string, includeInactive = false) {
  const labs = await cache.getOrSet(cacheKeys.labs(organizationId), CATALOG_TTL_SECONDS, async () => {
    const tenantDb = await getTenantDb(organizationId);
    return tenantDb.lab.findMany({ where: { organizationId }, orderBy: { name: "asc" } });
  });
  return includeInactive ? labs : labs.filter((lab) => lab.isActive);
}

interface LabInput {
  name?: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
  isActive?: boolean;
}

async function createLab(organizationId: string, input: LabInput & { name: string }) {
  const tenantDb = await getTenantDb(organizationId);
  const lab = await tenantDb.lab.create({ data: { organizationId, ...input } }).catch(rethrowAsAppError);
  await cache.del(cacheKeys.labs(organizationId));
  return lab;
}

async function updateLab(id: string, organizationId: string, input: LabInput) {
  const tenantDb = await getTenantDb(organizationId);
  const existing = await tenantDb.lab.findFirst({ where: { id, organizationId } });
  if (!existing) {
    throw new AppError("Lab not found", 404);
  }
  const lab = await tenantDb.lab.update({ where: { id }, data: input }).catch(rethrowAsAppError);
  await cache.del(cacheKeys.labs(organizationId));
  return lab;
}

// =====================================================================
// Cases
// =====================================================================

const personSelect = { id: true, firstName: true, lastName: true } as const;

const caseInclude = {
  patient: { select: personSelect },
  doctor: { select: personSelect },
  labItem: { select: { id: true, name: true, treatmentType: true } },
  lab: { select: { id: true, name: true, phone: true } },
  labPayments: { select: { type: true, amount: true } },
} satisfies Prisma.LabCaseInclude;

type CaseWithInclude = Prisma.LabCaseGetPayload<{ include: typeof caseInclude }>;

// Everything money-related on a case is derived here at read time, never
// stored (CLAUDE.md rule #7): what the clinic still owes the lab, whether
// that's unpaid/partially/fully paid, and the clinic's margin on the case.
function deriveMoney(labCase: CaseWithInclude) {
  const zero = new Prisma.Decimal(0);
  const paid = labCase.labPayments.filter((p) => p.type === "payment").reduce((s, p) => s.plus(p.amount), zero);
  const refunded = labCase.labPayments.filter((p) => p.type === "refund").reduce((s, p) => s.plus(p.amount), zero);
  const netPaid = paid.minus(refunded);
  const labCost = labCase.labCost;

  let labPaymentStatus: "not_billed" | "unpaid" | "partially_paid" | "paid" = "not_billed";
  if (labCost) {
    if (netPaid.lte(0)) labPaymentStatus = "unpaid";
    else if (netPaid.lt(labCost)) labPaymentStatus = "partially_paid";
    else labPaymentStatus = "paid";
  }

  return {
    labPaid: paid.toNumber(),
    labRefunded: refunded.toNumber(),
    labPending: labCost ? labCost.minus(netPaid).toNumber() : null,
    labPaymentStatus,
    marginAmount: labCost ? labCase.patientCharge.minus(labCost).toNumber() : null,
    isBelowCost: labCost ? labCase.patientCharge.lte(labCost) : false,
  };
}

function presentCase(labCase: CaseWithInclude) {
  const { labPayments: _payments, ...rest } = labCase;
  return { ...rest, ...deriveMoney(labCase) };
}

// "The doctor can charge anything, but it must be more than the actual
// price." Checked against the item's base price (× quantity) when the org
// has set one, and against the lab's real cost once an admin has recorded
// it. The DB CHECK constraint backs up the base-price half.
function assertChargeAboveCost(
  patientCharge: number,
  itemBasePrice: Prisma.Decimal | null,
  quantity: number,
  labCost: Prisma.Decimal | null,
) {
  const charge = new Prisma.Decimal(patientCharge);
  if (itemBasePrice) {
    const minimum = itemBasePrice.mul(quantity);
    if (charge.lte(minimum)) {
      throw new AppError(
        `patientCharge must be more than the item's price (${minimum.toFixed(2)} for quantity ${quantity})`,
        400,
      );
    }
  }
  if (labCost && charge.lte(labCost)) {
    throw new AppError(`patientCharge must be more than the lab's cost for this case (${labCost.toFixed(2)})`, 400);
  }
}

function assertValidSpecs(treatmentType: LabTreatmentType, specs: unknown) {
  const result = validateSpecifications(treatmentType, specs);
  if (!result.success) {
    throw new AppError("Invalid lab case specifications", 400, { specifications: result.errors });
  }
  return result.data as Prisma.InputJsonObject;
}

function normalizeTeeth(treatmentType: LabTreatmentType, toothNumbers: string[] = []) {
  const teeth = [...new Set(toothNumbers)];
  const rule = FORM_BY_TREATMENT[treatmentType].teeth;
  if (rule.required && teeth.length < rule.min) {
    throw new AppError(`${rule.label}: select at least ${rule.min} tooth/teeth for this treatment`, 400);
  }
  return teeth;
}

interface CaseCommonInput {
  toothNumbers?: string[];
  quantity?: number;
  specifications?: Record<string, unknown>;
  materialsSent?: string[];
  impressionMaterial?: string;
  impressionDisinfected?: boolean;
  priority?: LabCasePriority;
  tryInRequired?: boolean;
  expectedReturnDate?: Date | null;
  notes?: string;
  patientCharge?: number;
}

interface CreateLabCaseInput extends CaseCommonInput {
  patientId: string;
  labItemId: string;
  treatmentPlanItemId?: string;
  doctorId?: string;
  submit?: boolean;
  specifications: Record<string, unknown>;
  patientCharge: number;
}

async function resolveOrderingDoctor(organizationId: string, viewer: Viewer, requestedDoctorId?: string) {
  // A Doctor always orders as themselves — a doctorId in the body is only
  // honoured for an Org Admin ordering on a doctor's behalf.
  const doctorId = isOrgAdmin(viewer) && requestedDoctorId ? requestedDoctorId : viewer.userId;

  const tenantDb = await getTenantDb(organizationId);
  const doctor = await tenantDb.user.findFirst({
    where: { id: doctorId, organizationId, deletedAt: null, userRoles: { some: { role: { name: DOCTOR_ROLE } } } },
  });
  if (!doctor) {
    throw new AppError(
      requestedDoctorId || !isOrgAdmin(viewer)
        ? "Doctor not found in this organization"
        : "doctorId is required when the caller is not a doctor",
      400,
    );
  }
  return doctorId;
}

async function createCase(organizationId: string, viewer: Viewer, input: CreateLabCaseInput) {
  const tenantDb = await getTenantDb(organizationId);

  // Goes through the patient module's own scoped lookup (rule #11) — a
  // restricted Doctor can't order lab work for a patient they can't see.
  const patient = await patientService.findById(input.patientId, organizationId, viewer);
  if (!patient) {
    throw new AppError("Patient not found", 404);
  }

  const doctorId = await resolveOrderingDoctor(organizationId, viewer, input.doctorId);

  const item = await tenantDb.labItem.findFirst({ where: { id: input.labItemId, organizationId, isActive: true } });
  if (!item) {
    throw new AppError("Lab item not found in this organization's catalog", 404);
  }

  if (input.treatmentPlanItemId) {
    const planItem = await treatmentService.findPlanItemForPatient(
      organizationId,
      input.treatmentPlanItemId,
      input.patientId,
    );
    if (!planItem) {
      throw new AppError("Treatment plan item not found for this patient", 404);
    }
  }

  const specifications = assertValidSpecs(item.treatmentType, input.specifications);
  const toothNumbers = normalizeTeeth(item.treatmentType, input.toothNumbers);
  const quantity = input.quantity ?? 1;
  assertChargeAboveCost(input.patientCharge, item.basePrice, quantity, null);

  const status: LabCaseStatus = input.submit ? "ordered" : "draft";

  const created = await tenantDb
    .$transaction(async (tx) => {
      // Per-org counter, bumped atomically — concurrent creates can't be
      // handed the same case number.
      const [{ last_value: next }] = await tx.$queryRaw<{ last_value: number }[]>`
        INSERT INTO "lab_case_counters" ("organization_id", "last_value")
        VALUES (${organizationId}::uuid, 1)
        ON CONFLICT ("organization_id")
        DO UPDATE SET "last_value" = "lab_case_counters"."last_value" + 1
        RETURNING "last_value"`;

      const labCase = await tx.labCase.create({
        data: {
          organizationId,
          caseNumber: `LC-${String(next).padStart(6, "0")}`,
          patientId: input.patientId,
          doctorId,
          treatmentPlanItemId: input.treatmentPlanItemId,
          labItemId: item.id,
          treatmentType: item.treatmentType,
          toothNumbers,
          quantity,
          specifications,
          materialsSent: input.materialsSent ?? [],
          impressionMaterial: input.impressionMaterial,
          impressionDisinfected: input.impressionDisinfected,
          priority: input.priority,
          tryInRequired: input.tryInRequired,
          expectedReturnDate: input.expectedReturnDate ?? undefined,
          notes: input.notes,
          patientCharge: input.patientCharge,
          itemBasePrice: item.basePrice,
          status,
          createdById: viewer.userId,
        },
      });

      await tx.labCaseStatusHistory.create({
        data: { labCaseId: labCase.id, fromStatus: null, toStatus: status, changedById: viewer.userId },
      });

      return labCase;
    })
    .catch(rethrowAsAppError);

  return getCase(created.id, organizationId, viewer);
}

interface ListLabCaseFilters {
  status?: LabCaseStatus;
  patientId?: string;
  doctorId?: string;
  labId?: string;
  unassigned?: boolean;
  belowCost?: boolean;
}

async function listCases(
  organizationId: string,
  viewer: Viewer,
  pagination: PaginationOptions,
  filters: ListLabCaseFilters = {},
) {
  const tenantDb = await getTenantDb(organizationId);
  const scopedDoctorId = restrictedDoctorId(viewer);

  const where: Prisma.LabCaseWhereInput = {
    organizationId,
    ...(filters.status && { status: filters.status }),
    ...(filters.patientId && { patientId: filters.patientId }),
    ...(filters.labId && { labId: filters.labId }),
    // A restricted Doctor's own id always wins over any doctorId filter.
    ...((scopedDoctorId ?? filters.doctorId) && { doctorId: scopedDoctorId ?? filters.doctorId }),
    ...(filters.unassigned && { labId: null, status: "ordered" }),
    ...(filters.belowCost && {
      labCost: { not: null },
      patientCharge: { lte: tenantDb.labCase.fields.labCost },
    }),
  };
  const { skip, take } = toSkipTake(pagination);

  const [rows, total] = await tenantDb.$transaction([
    tenantDb.labCase.findMany({ where, include: caseInclude, orderBy: { createdAt: "desc" }, skip, take }),
    tenantDb.labCase.count({ where }),
  ]);

  return { data: rows.map(presentCase), meta: paginationMeta(pagination, total) };
}

// A restricted Doctor asking for someone else's case gets the same 404 as a
// case that doesn't exist — never a 403 that confirms it exists (same
// reasoning as patient.service.ts scopedWhere).
function scopedCaseWhere(id: string, organizationId: string, viewer: Viewer): Prisma.LabCaseWhereInput {
  const scopedDoctorId = restrictedDoctorId(viewer);
  return { id, organizationId, ...(scopedDoctorId && { doctorId: scopedDoctorId }) };
}

async function findScopedCase(id: string, organizationId: string, viewer: Viewer) {
  const tenantDb = await getTenantDb(organizationId);
  const labCase = await tenantDb.labCase.findFirst({ where: scopedCaseWhere(id, organizationId, viewer) });
  if (!labCase) {
    throw new AppError("Lab case not found", 404);
  }
  return labCase;
}

async function getCase(id: string, organizationId: string, viewer: Viewer) {
  const tenantDb = await getTenantDb(organizationId);
  const labCase = await tenantDb.labCase.findFirst({
    where: scopedCaseWhere(id, organizationId, viewer),
    include: {
      ...caseInclude,
      statusHistory: { include: { changedBy: { select: personSelect } }, orderBy: { changedAt: "asc" } },
    },
  });
  if (!labCase) {
    throw new AppError("Lab case not found", 404);
  }
  return presentCase(labCase);
}

const EDITABLE_SPEC_STATUSES: LabCaseStatus[] = ["draft", "ordered"];
const CLOSED_STATUSES: LabCaseStatus[] = ["delivered", "cancelled"];

// Clinical content (specs, teeth, quantity, what was sent) is locked once
// the case has physically left for the lab; the patient charge and the
// admin-ish fields stay editable until the case is delivered/cancelled.
async function updateCase(id: string, organizationId: string, viewer: Viewer, input: CaseCommonInput) {
  const tenantDb = await getTenantDb(organizationId);
  const existing = await findScopedCase(id, organizationId, viewer);
  assertCanModify(viewer, existing);

  if (CLOSED_STATUSES.includes(existing.status)) {
    throw new AppError(`A ${existing.status} lab case can no longer be edited`, 409);
  }

  const touchesClinicalContent =
    input.specifications !== undefined ||
    input.toothNumbers !== undefined ||
    input.quantity !== undefined ||
    input.materialsSent !== undefined ||
    input.impressionMaterial !== undefined ||
    input.impressionDisinfected !== undefined;
  if (touchesClinicalContent && !EDITABLE_SPEC_STATUSES.includes(existing.status)) {
    throw new AppError("Specifications, teeth and materials are locked once the case has been sent to the lab", 409);
  }

  const data: Prisma.LabCaseUpdateInput = {
    materialsSent: input.materialsSent,
    impressionMaterial: input.impressionMaterial,
    impressionDisinfected: input.impressionDisinfected,
    priority: input.priority,
    tryInRequired: input.tryInRequired,
    expectedReturnDate: input.expectedReturnDate,
    notes: input.notes,
  };
  if (input.specifications !== undefined) {
    data.specifications = assertValidSpecs(existing.treatmentType, input.specifications);
  }
  if (input.toothNumbers !== undefined) {
    data.toothNumbers = normalizeTeeth(existing.treatmentType, input.toothNumbers);
  }

  const quantity = input.quantity ?? existing.quantity;
  if (input.patientCharge !== undefined || input.quantity !== undefined) {
    assertChargeAboveCost(
      input.patientCharge ?? existing.patientCharge.toNumber(),
      existing.itemBasePrice,
      quantity,
      existing.labCost,
    );
    data.patientCharge = input.patientCharge;
    data.quantity = input.quantity;
  }

  const chargeChanges =
    input.patientCharge !== undefined && !existing.patientCharge.equals(input.patientCharge)
      ? { patientCharge: { from: existing.patientCharge, to: input.patientCharge } }
      : null;

  await tenantDb
    .$transaction([
      tenantDb.labCase.update({ where: { id }, data }),
      ...(chargeChanges
        ? [
            auditService.record(tenantDb, {
              organizationId,
              actorId: viewer.userId,
              action: "lab_case.cost_change",
              entityType: "lab_case",
              entityId: id,
              patientId: existing.patientId,
              changes: chargeChanges,
            }),
          ]
        : []),
    ])
    .catch(rethrowAsAppError);
  return getCase(id, organizationId, viewer);
}

// Who may make each status move: "owner" = the case's own doctor (or an Org
// Admin), "admin" = Org Admin only. Lab-side progress (sent → in progress →
// ready → received) is the admin's; a lab won't always report every step,
// so intermediate steps may be skipped.
type TransitionActor = "owner" | "admin";
const TRANSITIONS: Record<LabCaseStatus, Partial<Record<LabCaseStatus, TransitionActor>>> = {
  draft: { ordered: "owner", cancelled: "owner" },
  ordered: { sent_to_lab: "admin", cancelled: "owner" },
  sent_to_lab: { in_progress: "admin", ready: "admin", received: "admin", cancelled: "admin" },
  in_progress: { ready: "admin", received: "admin", cancelled: "admin" },
  ready: { received: "admin", cancelled: "admin" },
  received: { delivered: "owner", cancelled: "admin" },
  delivered: {},
  cancelled: {},
};

async function changeStatus(
  id: string,
  organizationId: string,
  viewer: Viewer,
  input: { status: LabCaseStatus; note?: string },
) {
  const tenantDb = await getTenantDb(organizationId);
  const existing = await findScopedCase(id, organizationId, viewer);

  const actor = TRANSITIONS[existing.status][input.status];
  if (!actor) {
    throw new AppError(`Cannot move a lab case from ${existing.status} to ${input.status}`, 409);
  }
  if (actor === "admin" && !isOrgAdmin(viewer)) {
    throw new AppError(`Only an Org Admin can move a lab case to ${input.status}`, 403);
  }
  assertCanModify(viewer, existing);

  if (input.status === "sent_to_lab" && !existing.labId) {
    throw new AppError("Assign a lab (POST /lab/cases/{id}/assign) before marking the case as sent", 409);
  }

  await tenantDb
    .$transaction(async (tx) => {
      // Guarded on the status we just read, so two concurrent transitions
      // can't both apply.
      const { count } = await tx.labCase.updateMany({
        where: { id, organizationId, status: existing.status },
        data: {
          status: input.status,
          ...(input.status === "sent_to_lab" && { sentAt: new Date() }),
          ...(input.status === "cancelled" && { cancelReason: input.note }),
        },
      });
      if (count === 0) {
        throw new AppError("Lab case status changed concurrently — reload and try again", 409);
      }
      await tx.labCaseStatusHistory.create({
        data: {
          labCaseId: id,
          fromStatus: existing.status,
          toStatus: input.status,
          note: input.note,
          changedById: viewer.userId,
        },
      });
    })
    .catch(rethrowAsAppError);

  return getCase(id, organizationId, viewer);
}

const ASSIGNABLE_STATUSES: LabCaseStatus[] = ["ordered", "sent_to_lab", "in_progress", "ready", "received"];

// Org Admin decides which lab the case goes to and records what that lab
// charges. Not blocked when the lab's cost turns out to be at/above the
// patient charge — the lab's bill is a fact that must be recorded — but the
// case then reads back isBelowCost: true and shows up under ?belowCost=true.
async function assignLab(
  id: string,
  organizationId: string,
  viewer: Viewer,
  input: { labId: string; labCost: number; expectedReturnDate?: Date },
) {
  const tenantDb = await getTenantDb(organizationId);
  const existing = await findScopedCase(id, organizationId, viewer);

  if (!ASSIGNABLE_STATUSES.includes(existing.status)) {
    throw new AppError(`A lab can't be assigned while the case is ${existing.status}`, 409);
  }

  const lab = await tenantDb.lab.findFirst({ where: { id: input.labId, organizationId, isActive: true } });
  if (!lab) {
    throw new AppError("Lab not found in this organization", 404);
  }

  if (existing.labId && existing.labId !== input.labId) {
    const paymentCount = await tenantDb.labPayment.count({ where: { labCaseId: id, organizationId } });
    if (paymentCount > 0) {
      throw new AppError("This case already has payments recorded to its current lab — it can't be moved to another lab", 409);
    }
  }

  await tenantDb
    .$transaction([
      tenantDb.labCase.update({
        where: { id },
        data: {
          labId: input.labId,
          labCost: input.labCost,
          assignedById: viewer.userId,
          assignedAt: new Date(),
          ...(input.expectedReturnDate && { expectedReturnDate: input.expectedReturnDate }),
        },
      }),
      tenantDb.labCaseStatusHistory.create({
        data: {
          labCaseId: id,
          fromStatus: existing.status,
          toStatus: existing.status,
          note: `Assigned to ${lab.name} (lab cost ${input.labCost.toFixed(2)})`,
          changedById: viewer.userId,
        },
      }),
      ...(existing.labCost === null || !existing.labCost.equals(input.labCost) || existing.labId !== input.labId
        ? [
            auditService.record(tenantDb, {
              organizationId,
              actorId: viewer.userId,
              action: "lab_case.cost_change",
              entityType: "lab_case",
              entityId: id,
              patientId: existing.patientId,
              changes: {
                labCost: { from: existing.labCost, to: input.labCost },
                ...(existing.labId !== input.labId && { labId: { from: existing.labId, to: input.labId } }),
              },
            }),
          ]
        : []),
    ])
    .catch(rethrowAsAppError);

  return getCase(id, organizationId, viewer);
}

// =====================================================================
// Payments to the lab (append-only, Org Admin)
// =====================================================================

const labPaymentSelect = {
  id: true,
  labCaseId: true,
  type: true,
  method: true,
  amount: true,
  reference: true,
  notes: true,
  paidAt: true,
  recordedById: true,
  recordedAt: true,
} satisfies Prisma.LabPaymentSelect;

interface RecordLabPaymentInput {
  type?: PaymentType;
  method?: PaymentMethod;
  amount: number;
  reference?: string;
  notes?: string;
  paidAt?: Date;
}

async function recordLabPayment(id: string, organizationId: string, viewer: Viewer, input: RecordLabPaymentInput) {
  const tenantDb = await getTenantDb(organizationId);
  const existing = await findScopedCase(id, organizationId, viewer);

  if (!existing.labId || !existing.labCost) {
    throw new AppError("Assign a lab and its cost before recording payments to it", 409);
  }

  const payments = await tenantDb.labPayment.findMany({ where: { labCaseId: id, organizationId } });
  const netPaid = payments.reduce(
    (sum, p) => (p.type === "payment" ? sum.plus(p.amount) : sum.minus(p.amount)),
    new Prisma.Decimal(0),
  );
  const amount = new Prisma.Decimal(input.amount);
  const type = input.type ?? "payment";

  if (type === "payment" && netPaid.plus(amount).gt(existing.labCost)) {
    throw new AppError(
      `Payment exceeds what is still owed to the lab (${existing.labCost.minus(netPaid).toFixed(2)})`,
      400,
    );
  }
  if (type === "refund" && amount.gt(netPaid)) {
    throw new AppError(`Refund exceeds what has been paid to the lab (${netPaid.toFixed(2)})`, 400);
  }

  return tenantDb
    .$transaction(async (tx) => {
      const payment = await tx.labPayment.create({
        data: {
          organizationId,
          labCaseId: id,
          type,
          method: input.method,
          amount: input.amount,
          reference: input.reference,
          notes: input.notes,
          paidAt: input.paidAt,
          recordedById: viewer.userId,
        },
        select: labPaymentSelect,
      });
      await auditService.record(tx, {
        organizationId,
        actorId: viewer.userId,
        action: type === "refund" ? "lab_refund.record" : "lab_payment.record",
        entityType: "lab_payment",
        entityId: payment.id,
        patientId: existing.patientId,
        metadata: { labCaseId: id, labId: existing.labId, amount: payment.amount, method: payment.method },
      });
      return payment;
    })
    .catch(rethrowAsAppError);
}

async function listLabPayments(id: string, organizationId: string, viewer: Viewer) {
  const tenantDb = await getTenantDb(organizationId);
  await findScopedCase(id, organizationId, viewer);
  return tenantDb.labPayment.findMany({
    where: { labCaseId: id, organizationId },
    select: labPaymentSelect,
    orderBy: { paidAt: "desc" },
  });
}

// =====================================================================
// Smart defaults & billing hooks
// =====================================================================

// Pre-fill for a new case (guide section 8): the last shade recorded for
// this patient, and the doctor's last specifications for the same item.
async function getDefaults(organizationId: string, viewer: Viewer, patientId: string, labItemId?: string) {
  const tenantDb = await getTenantDb(organizationId);
  const scopedDoctorId = restrictedDoctorId(viewer);

  const recentForPatient = await tenantDb.labCase.findMany({
    where: { organizationId, patientId, ...(scopedDoctorId && { doctorId: scopedDoctorId }) },
    select: { specifications: true },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  const lastShade =
    recentForPatient
      .map((c) => c.specifications as Record<string, unknown>)
      .map((s) => s.shade ?? s.toothShade)
      .find((shade) => shade !== undefined) ?? null;

  const lastForItem = labItemId
    ? await tenantDb.labCase.findFirst({
        where: { organizationId, labItemId, doctorId: viewer.userId },
        select: { specifications: true, materialsSent: true, impressionMaterial: true },
        orderBy: { createdAt: "desc" },
      })
    : null;

  return {
    lastShade,
    lastSpecifications: lastForItem?.specifications ?? null,
    lastMaterialsSent: lastForItem?.materialsSent ?? null,
    lastImpressionMaterial: lastForItem?.impressionMaterial ?? null,
  };
}

// What the patient owes for lab work — summed into the derived balance by
// billing.service.ts (rule #11: billing asks this module, never reads
// lab_cases itself). Drafts haven't been ordered and cancelled cases aren't
// charged; optionally narrowed to cases sent from one treatment plan.
const NON_BILLABLE_STATUSES: LabCaseStatus[] = ["draft", "cancelled"];

async function getBillableTotal(organizationId: string, patientId: string, treatmentPlanId?: string) {
  const tenantDb = await getTenantDb(organizationId);
  const result = await tenantDb.labCase.aggregate({
    where: {
      organizationId,
      patientId,
      status: { notIn: NON_BILLABLE_STATUSES },
      ...(treatmentPlanId && { treatmentPlanItem: { treatmentPlanId } }),
    },
    _sum: { patientCharge: true },
  });
  return Number(result._sum.patientCharge ?? 0);
}

// =====================================================================
// Read-only aggregates for the analytics module and the admin overview.
// =====================================================================

async function billableCharges(organizationId: string) {
  const tenantDb = await getTenantDb(organizationId);
  const cases = await tenantDb.labCase.findMany({
    where: { organizationId, status: { notIn: NON_BILLABLE_STATUSES } },
    select: { patientId: true, createdAt: true, patientCharge: true },
  });
  return cases.map((c) => ({ patientId: c.patientId, chargedAt: c.createdAt, amount: Number(c.patientCharge) }));
}

const AT_LAB_STATUSES: LabCaseStatus[] = ["ordered", "sent_to_lab", "in_progress"];
const OPEN_STATUSES: LabCaseStatus[] = [...AT_LAB_STATUSES, "ready", "received"];

// Open cases needing someone's action. `today` is the org-local calendar date.
async function attentionItems(organizationId: string, today: Date, limit = 5) {
  const tenantDb = await getTenantDb(organizationId);
  const cases = await tenantDb.labCase.findMany({
    where: { organizationId, status: { in: OPEN_STATUSES } },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      caseNumber: true,
      status: true,
      priority: true,
      expectedReturnDate: true,
      createdAt: true,
      patient: { select: { id: true, firstName: true, lastName: true, phone: true } },
      doctor: { select: { id: true, firstName: true, lastName: true } },
      lab: { select: { id: true, name: true } },
      labItem: { select: { name: true } },
    },
  });

  const bucket = (matches: typeof cases) => ({ count: matches.length, cases: matches.slice(0, limit) });
  const overdue = cases
    .filter((c) => AT_LAB_STATUSES.includes(c.status) && c.expectedReturnDate !== null && c.expectedReturnDate < today)
    .sort((a, b) => a.expectedReturnDate!.getTime() - b.expectedReturnDate!.getTime());

  return {
    unassigned: bucket(cases.filter((c) => c.status === "ordered" && c.lab === null)),
    overdue: bucket(overdue),
    readyForPickup: bucket(cases.filter((c) => c.status === "ready")),
    awaitingDelivery: bucket(cases.filter((c) => c.status === "received")),
    urgent: bucket(cases.filter((c) => c.priority !== "normal")),
  };
}

// A doctor's own lab orders for their personal overview. Deliberately a
// separate select from attentionItems: no lab (vendor), lab cost, margin,
// patient charge or lab payments — a doctor never sees the clinic's profit
// side of lab work, only what they ordered and where it stands.
async function doctorCaseOverview(organizationId: string, doctorId: string, today: Date, limit = 5) {
  const tenantDb = await getTenantDb(organizationId);
  const cases = await tenantDb.labCase.findMany({
    where: { organizationId, doctorId, status: { in: OPEN_STATUSES } },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      caseNumber: true,
      status: true,
      priority: true,
      toothNumbers: true,
      quantity: true,
      expectedReturnDate: true,
      createdAt: true,
      patient: { select: { id: true, firstName: true, lastName: true, phone: true } },
      labItem: { select: { name: true } },
    },
  });

  const bucket = (matches: typeof cases) => ({ count: matches.length, cases: matches.slice(0, limit) });
  const overdue = cases
    .filter((c) => AT_LAB_STATUSES.includes(c.status) && c.expectedReturnDate !== null && c.expectedReturnDate < today)
    .sort((a, b) => a.expectedReturnDate!.getTime() - b.expectedReturnDate!.getTime());

  return {
    open: cases.length,
    withLab: bucket(cases.filter((c) => AT_LAB_STATUSES.includes(c.status))),
    overdue: bucket(overdue),
    readyForPickup: bucket(cases.filter((c) => c.status === "ready")),
    awaitingDelivery: bucket(cases.filter((c) => c.status === "received")),
    urgent: bucket(cases.filter((c) => c.priority !== "normal")),
  };
}

export interface LabCaseFact {
  id: string;
  status: LabCaseStatus;
  treatmentType: LabTreatmentType;
  labId: string | null;
  labName: string | null;
  patientCharge: number;
  labCost: number | null;
  expectedReturnDate: Date | null;
  sentAt: Date | null;
  receivedAt: Date | null;
}

// One row per non-draft case created in range, with sent/received instants
// recovered from the append-only status history.
async function caseFacts(organizationId: string, range: DateRange, doctorId?: string): Promise<LabCaseFact[]> {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.$queryRaw<LabCaseFact[]>`
    SELECT c.id::text AS id, c.status::text AS status, c.treatment_type::text AS "treatmentType",
      c.lab_id::text AS "labId", l.name AS "labName",
      c.patient_charge::float8 AS "patientCharge", c.lab_cost::float8 AS "labCost",
      c.expected_return_date AS "expectedReturnDate",
      coalesce(c.sent_at, (SELECT min(h.changed_at) FROM lab_case_status_history h
        WHERE h.lab_case_id = c.id AND h.to_status = 'sent_to_lab')) AS "sentAt",
      (SELECT min(h.changed_at) FROM lab_case_status_history h
        WHERE h.lab_case_id = c.id AND h.to_status IN ('received', 'delivered')) AS "receivedAt"
    FROM lab_cases c
    LEFT JOIN labs l ON l.id = c.lab_id
    WHERE c.organization_id = ${uuidParam(organizationId)}
      AND ${inRangeSql("c.created_at", range)}
      AND c.status <> 'draft'
      ${doctorId ? Prisma.sql`AND c.doctor_id = ${uuidParam(doctorId)}` : Prisma.empty}`;
}

async function caseSeries(organizationId: string, period: BucketedRange, doctorId?: string) {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.$queryRaw<{ bucket: string; count: number }[]>`
    SELECT ${bucketSql("created_at", period.granularity, period.timezone)} AS bucket, count(*)::int AS count
    FROM lab_cases
    WHERE organization_id = ${uuidParam(organizationId)}
      AND ${inRangeSql("created_at", period)}
      AND status <> 'draft'
      ${doctorId ? Prisma.sql`AND doctor_id = ${uuidParam(doctorId)}` : Prisma.empty}
    GROUP BY 1`;
}

// Money the clinic paid TO labs in range.
async function labPaymentTotals(organizationId: string, range: DateRange) {
  const tenantDb = await getTenantDb(organizationId);
  const rows = await tenantDb.labPayment.groupBy({
    by: ["type"],
    where: { organizationId, paidAt: { gte: range.from, lt: range.to } },
    _sum: { amount: true },
  });
  const totals = { paid: 0, refunded: 0 };
  for (const row of rows) {
    if (row.type === "payment") totals.paid += Number(row._sum.amount ?? 0);
    else totals.refunded += Number(row._sum.amount ?? 0);
  }
  return totals;
}

export const labService = {
  listItems,
  createItem,
  updateItem,
  listLabs,
  createLab,
  updateLab,
  createCase,
  listCases,
  getCase,
  updateCase,
  changeStatus,
  assignLab,
  recordLabPayment,
  listLabPayments,
  getDefaults,
  getBillableTotal,
  billableCharges,
  attentionItems,
  doctorCaseOverview,
  caseFacts,
  caseSeries,
  labPaymentTotals,
};
