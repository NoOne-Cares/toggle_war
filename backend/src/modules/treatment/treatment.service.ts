import {
  AppointmentType,
  ItemScope,
  PlanItemStatus,
  PricingUnit,
  PrismaClient,
  Prisma,
  TreatmentPlanStatus,
} from "@/generated/tenant-client";
import { getTenantDb } from "@/lib/tenant-db";
import { AppError } from "@/middlewares/error-handler";
import { rethrowAsAppError } from "@/lib/prisma-errors";
import { auditService } from "@/modules/audit/audit.service";
import { appointmentService } from "@/modules/appointments/appointment.service";
import { BucketedRange, DateRange, bucketSql, inRangeSql, uuidParam } from "@/lib/date-buckets";
import { treatmentImageSelect } from "@/modules/treatment/treatment-image.service";

interface CreateProcedureCatalogInput {
  categoryName: string;
  name: string;
  code?: string;
  requiresTooth?: boolean;
  requiresSurface?: boolean;
  defaultPrice?: number;
  pricingUnit?: PricingUnit;
}

async function listProcedureCatalog(organizationId: string) {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.procedure.findMany({
    where: { OR: [{ organizationId }, { organizationId: null }], isActive: true },
    include: { category: true },
    orderBy: [{ category: { name: "asc" } }, { name: "asc" }],
  });
}

async function createProcedureCatalogEntry(organizationId: string, input: CreateProcedureCatalogInput) {
  const tenantDb = await getTenantDb(organizationId);

  const category = await tenantDb.procedureCategory.upsert({
    where: { name: input.categoryName },
    update: {},
    create: { name: input.categoryName },
  });

  return tenantDb.procedure
    .create({
      data: {
        organizationId,
        categoryId: category.id,
        name: input.name,
        code: input.code,
        requiresTooth: input.requiresTooth,
        requiresSurface: input.requiresSurface,
        defaultPrice: input.defaultPrice,
        pricingUnit: input.pricingUnit,
      },
      include: { category: true },
    })
    .catch(rethrowAsAppError);
}

// Shared by the dedicated POST /procedures/catalog endpoint (above) and
// addPlanItem's saveToCatalog path below — promotes a name typed as a
// one-off custom procedure into a reusable org catalog entry. Reuses an
// existing entry of the same name rather than erroring, so recording the
// same "not in the list" procedure twice doesn't create duplicates.
async function ensureProcedureCatalogEntry(
  tenantDb: PrismaClient,
  organizationId: string,
  categoryName: string,
  name: string,
  defaultPrice?: number,
  pricingUnit?: PricingUnit,
) {
  const category = await tenantDb.procedureCategory.upsert({
    where: { name: categoryName },
    update: {},
    create: { name: categoryName },
  });
  return tenantDb.procedure.upsert({
    where: { organizationId_name: { organizationId, name } },
    update: {},
    create: { organizationId, categoryId: category.id, name, defaultPrice, pricingUnit },
  });
}

// What a new plan item's default (catalog) price is, for what it covers.
// A per-tooth procedure done on several teeth as one item suggests
// price × teeth — so accepting the suggestion needs no override reason.
// A procedure already priced per quadrant/arch/mouth suggests its price
// as-is (the doctor adjusts, with a reason, if it covers more or less).
function defaultPriceFor(
  procedure: { defaultPrice: Prisma.Decimal | null; pricingUnit: PricingUnit },
  coveredTeethCount: number,
): Prisma.Decimal | null {
  if (procedure.defaultPrice === null) return null;
  if (procedure.pricingUnit === "tooth" && coveredTeethCount > 1) {
    return procedure.defaultPrice.mul(coveredTeethCount);
  }
  return procedure.defaultPrice;
}

// The catalog unit a custom procedure promoted from this item should get.
// A hand-picked group's one price isn't a per-tooth price, so it isn't
// kept as the catalog default (see addPlanItem).
const PRICING_UNIT_FOR_SCOPE: Record<ItemScope, PricingUnit> = {
  tooth: "tooth",
  teeth: "tooth",
  quadrant: "quadrant",
  arch: "arch",
  mouth: "mouth",
};

const planSelect = {
  id: true,
  organizationId: true,
  patientId: true,
  createdById: true,
  status: true,
  estimatedVisits: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.TreatmentPlanSelect;

interface CreateTreatmentPlanInput {
  patientId: string;
  estimatedVisits?: number;
  notes?: string;
}

async function createTreatmentPlan(organizationId: string, createdById: string, input: CreateTreatmentPlanInput) {
  const tenantDb = await getTenantDb(organizationId);

  const patient = await tenantDb.patient.findFirst({
    where: { id: input.patientId, organizationId, deletedAt: null },
  });
  if (!patient) {
    throw new AppError("Patient not found in this organization", 404);
  }

  return tenantDb.treatmentPlan.create({
    data: {
      organizationId,
      patientId: input.patientId,
      createdById,
      estimatedVisits: input.estimatedVisits,
      notes: input.notes,
    },
    select: planSelect,
  });
}

interface ListTreatmentPlanFilters {
  patientId?: string;
  status?: TreatmentPlanStatus;
}

async function listTreatmentPlans(organizationId: string, filters: ListTreatmentPlanFilters = {}) {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.treatmentPlan.findMany({
    where: {
      organizationId,
      ...(filters.patientId && { patientId: filters.patientId }),
      ...(filters.status && { status: filters.status }),
    },
    select: planSelect,
    orderBy: { createdAt: "desc" },
  });
}

async function findTreatmentPlanById(id: string, organizationId: string) {
  const tenantDb = await getTenantDb(organizationId);
  const plan = await tenantDb.treatmentPlan.findFirst({ where: { id, organizationId }, select: planSelect });
  if (!plan) return null;

  const items = await tenantDb.treatmentPlanItem.findMany({
    where: { treatmentPlanId: id, organizationId },
    include: {
      procedure: true,
      images: { where: { deletedAt: null }, select: treatmentImageSelect, orderBy: { uploadedAt: "asc" } },
    },
    orderBy: [{ phase: "asc" }, { priority: "asc" }],
  });

  return { ...plan, items };
}

interface UpdateTreatmentPlanInput {
  status?: TreatmentPlanStatus;
  estimatedVisits?: number;
  notes?: string;
}

async function updateTreatmentPlan(id: string, organizationId: string, input: UpdateTreatmentPlanInput) {
  const tenantDb = await getTenantDb(organizationId);

  const existing = await tenantDb.treatmentPlan.findFirst({ where: { id, organizationId } });
  if (!existing) {
    throw new AppError("Treatment plan not found", 404);
  }

  const statusChanged = input.status !== undefined && input.status !== existing.status;

  return tenantDb.$transaction(async (tx) => {
    const updated = await tx.treatmentPlan.update({
      where: { id },
      data: input,
      select: planSelect,
    });
    if (statusChanged) {
      await auditService.record(tx, {
        organizationId,
        action: "treatment_plan.status_change",
        entityType: "treatment_plan",
        entityId: id,
        patientId: existing.patientId,
        changes: { status: { from: existing.status, to: input.status } },
      });
    }
    return updated;
  });
}

const planItemSelect = {
  id: true,
  organizationId: true,
  treatmentPlanId: true,
  encounterId: true,
  diagnosisId: true,
  scope: true,
  toothNumber: true,
  region: true,
  coveredTeeth: true,
  surfaces: true,
  procedureId: true,
  customProcedureLabel: true,
  defaultPrice: true,
  agreedPrice: true,
  priceOverrideReason: true,
  priority: true,
  phase: true,
  status: true,
  notes: true,
  appointmentId: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.TreatmentPlanItemSelect;

interface AddPlanItemInput {
  encounterId?: string;
  diagnosisId?: string;
  // Validated together in createPlanItemSchema: a tooth item has toothNumber;
  // any other scope has teeth (and region for a quadrant or arch).
  scope?: ItemScope;
  toothNumber?: string;
  region?: string;
  teeth?: string[];
  surfaces?: ("mesial" | "distal" | "occlusal" | "buccal" | "lingual" | "incisal" | "whole")[];
  procedureId?: string;
  customProcedureLabel?: string;
  // When customProcedureLabel is used and this is true, the label is also
  // promoted into a reusable org catalog entry (see
  // ensureProcedureCatalogEntry above) instead of staying a one-off value —
  // "enter custom if not in the list" without losing it for next time.
  saveToCatalog?: boolean;
  categoryName?: string;
  agreedPrice?: number;
  priceOverrideReason?: string;
  priority?: number;
  phase?: number;
  notes?: string;
}

// agreedPrice defaults to the procedure's own default price when omitted;
// if the caller supplies one that differs from the default, a reason is
// required — enforced here first (a clean 400) AND by the DB CHECK
// constraint as the backstop (see CLAUDE.md rule: the app check is the
// primary defense, the DB constraint is the last line of defense, same
// pattern as the appointment double-booking exclusion constraint).
async function addPlanItem(
  treatmentPlanId: string,
  organizationId: string,
  createdById: string,
  input: AddPlanItemInput,
) {
  const tenantDb = await getTenantDb(organizationId);

  const plan = await tenantDb.treatmentPlan.findFirst({ where: { id: treatmentPlanId, organizationId } });
  if (!plan) {
    throw new AppError("Treatment plan not found", 404);
  }

  // One item, one price, whatever it covers: a tooth, or the teeth of a
  // group, quadrant, arch or the mouth.
  const scope: ItemScope = input.scope ?? "tooth";
  const coveredTeeth =
    scope === "tooth" ? (input.toothNumber ? [input.toothNumber] : []) : [...new Set(input.teeth ?? [])];

  let procedureId = input.procedureId;
  let defaultPrice: Prisma.Decimal | null = null;
  if (procedureId) {
    const procedure = await tenantDb.procedure.findFirst({
      where: { id: procedureId, OR: [{ organizationId }, { organizationId: null }] },
    });
    if (!procedure) {
      throw new AppError("Procedure not found in the catalog", 404);
    }
    defaultPrice = defaultPriceFor(procedure, coveredTeeth.length);
  } else if (input.customProcedureLabel && input.saveToCatalog) {
    // A group's one price isn't a per-tooth price, so it isn't kept as the
    // new catalog entry's default; a region's price is, for that region.
    const created = await ensureProcedureCatalogEntry(
      tenantDb,
      organizationId,
      input.categoryName ?? "Custom",
      input.customProcedureLabel,
      scope === "teeth" ? undefined : input.agreedPrice,
      PRICING_UNIT_FOR_SCOPE[scope],
    );
    procedureId = created.id;
    defaultPrice = defaultPriceFor(created, coveredTeeth.length);
  }

  const agreedPrice = input.agreedPrice ?? (defaultPrice ? Number(defaultPrice) : undefined);
  if (agreedPrice === undefined) {
    throw new AppError("agreedPrice is required (this procedure has no default price to fall back on)", 400);
  }
  if (defaultPrice !== null && agreedPrice !== Number(defaultPrice) && !input.priceOverrideReason) {
    throw new AppError("priceOverrideReason is required when agreedPrice differs from the default price", 400);
  }

  const priceOverridden = defaultPrice !== null && agreedPrice !== Number(defaultPrice);

  return tenantDb
    .$transaction(async (tx) => {
      const item = await tx.treatmentPlanItem.create({
        data: {
          organizationId,
          treatmentPlanId,
          encounterId: input.encounterId,
          diagnosisId: input.diagnosisId,
          scope,
          toothNumber: scope === "tooth" ? input.toothNumber : null,
          region: scope === "quadrant" || scope === "arch" ? input.region : null,
          coveredTeeth,
          surfaces: scope === "tooth" ? input.surfaces : [],
          procedureId,
          customProcedureLabel: input.customProcedureLabel,
          defaultPrice: defaultPrice ?? undefined,
          agreedPrice,
          priceOverrideReason: input.priceOverrideReason,
          priority: input.priority,
          phase: input.phase,
          notes: input.notes,
          createdById,
        },
        select: planItemSelect,
      });
      if (priceOverridden) {
        await auditService.record(tx, {
          organizationId,
          actorId: createdById,
          action: "treatment_item.price_override",
          entityType: "treatment_plan_item",
          entityId: item.id,
          patientId: plan.patientId,
          changes: { agreedPrice: { from: defaultPrice, to: agreedPrice } },
          metadata: { reason: input.priceOverrideReason },
        });
      }
      return item;
    })
    .catch(rethrowAsAppError);
}

interface UpdatePlanItemInput {
  status?: PlanItemStatus;
  agreedPrice?: number;
  priceOverrideReason?: string;
  priority?: number;
  phase?: number;
  notes?: string;
}

async function updatePlanItem(id: string, organizationId: string, input: UpdatePlanItemInput) {
  const tenantDb = await getTenantDb(organizationId);

  const existing = await tenantDb.treatmentPlanItem.findFirst({
    where: { id, organizationId },
    include: { treatmentPlan: { select: { patientId: true } } },
  });
  if (!existing) {
    throw new AppError("Treatment plan item not found", 404);
  }

  if (input.agreedPrice !== undefined && existing.defaultPrice !== null) {
    const newReason = input.priceOverrideReason ?? existing.priceOverrideReason;
    if (input.agreedPrice !== Number(existing.defaultPrice) && !newReason) {
      throw new AppError("priceOverrideReason is required when agreedPrice differs from the default price", 400);
    }
  }

  const statusChanged = input.status !== undefined && input.status !== existing.status;

  const priceChanges =
    input.agreedPrice !== undefined && input.agreedPrice !== Number(existing.agreedPrice)
      ? { agreedPrice: { from: existing.agreedPrice, to: input.agreedPrice } }
      : null;
  const cancelled = statusChanged && input.status === "cancelled";

  return tenantDb
    .$transaction(async (tx) => {
      const updated = await tx.treatmentPlanItem.update({
        where: { id },
        data: {
          ...input,
          ...(statusChanged && { completedAt: input.status === "completed" ? new Date() : null }),
        },
        select: planItemSelect,
      });
      const base = {
        organizationId,
        entityType: "treatment_plan_item",
        entityId: id,
        patientId: existing.treatmentPlan.patientId,
      };
      if (priceChanges) {
        await auditService.record(tx, {
          ...base,
          action: "treatment_item.price_change",
          changes: priceChanges,
          metadata: { reason: updated.priceOverrideReason },
        });
      }
      if (cancelled) {
        await auditService.record(tx, {
          ...base,
          action: "treatment_item.cancel",
          changes: { status: { from: existing.status, to: "cancelled" } },
          metadata: { agreedPrice: updated.agreedPrice },
        });
      }
      return updated;
    })
    .catch(rethrowAsAppError);
}

interface BookPhaseAppointmentInput {
  date: Date;
  startTime?: string;
  durationMinutes?: number;
  notes?: string;
  appointmentType?: AppointmentType;
}

// Called when a doctor planning a multi-phase treatment plan picks a date
// for the next visit — books the appointment through the one shared
// AppointmentService.book() path (CLAUDE.md rule #5, never a second booking
// path) and then links every plan item in that phase back to it, so "what
// appointment covers phase 2" is a direct lookup rather than free-text notes.
async function bookPhaseAppointment(
  treatmentPlanId: string,
  organizationId: string,
  phase: number,
  doctorId: string,
  actorRoles: string[],
  input: BookPhaseAppointmentInput,
) {
  const tenantDb = await getTenantDb(organizationId);

  const plan = await tenantDb.treatmentPlan.findFirst({ where: { id: treatmentPlanId, organizationId } });
  if (!plan) {
    throw new AppError("Treatment plan not found", 404);
  }

  const items = await tenantDb.treatmentPlanItem.findMany({ where: { treatmentPlanId, organizationId, phase } });
  if (items.length === 0) {
    throw new AppError(`No treatment plan items found for phase ${phase}`, 404);
  }

  const patient = await tenantDb.patient.findFirst({
    where: { id: plan.patientId, organizationId, deletedAt: null },
  });
  if (!patient) {
    throw new AppError("Patient not found in this organization", 404);
  }

  const appointment = await appointmentService.book({
    organizationId,
    patientId: plan.patientId,
    // Ignored by book() since patientId already matches this patient (see
    // its own comment) — the type still requires a full payload, so this is
    // just an inert placeholder built from the patient's own current details.
    patient: { firstName: patient.firstName, lastName: patient.lastName, phone: patient.phone },
    doctorId,
    appointmentType: input.appointmentType,
    date: input.date,
    startTime: input.startTime,
    durationMinutes: input.durationMinutes,
    notes: input.notes ?? `Phase ${phase} of treatment plan ${treatmentPlanId}`,
    actor: { channel: "staff", userId: doctorId, roles: actorRoles },
  });

  await tenantDb.treatmentPlanItem.updateMany({
    where: { treatmentPlanId, organizationId, phase },
    data: { appointmentId: appointment.id },
  });

  return { appointment, updatedItemCount: items.length };
}

// Used by the dental-chart module's "existing history" view (see
// dental-chart.service.ts) — treatment plan items carry the tooth they're
// for, joined through the plan for patientId since items don't store it
// directly. Includes group, quadrant, arch and mouth items that cover the
// tooth (scope tells the caller it was charged as part of a region).
async function listPlanItemsForTooth(patientId: string, organizationId: string, toothNumber: string) {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.treatmentPlanItem.findMany({
    where: {
      organizationId,
      treatmentPlan: { patientId },
      OR: [{ toothNumber }, { coveredTeeth: { has: toothNumber } }],
    },
    include: { procedure: true },
    orderBy: { createdAt: "asc" },
  });
}

// Used by the lab module's "Send to Lab" path (lab.service.ts) to confirm a
// plan item really belongs to this patient before linking a lab case to it.
async function findPlanItemForPatient(organizationId: string, itemId: string, patientId: string) {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.treatmentPlanItem.findFirst({
    where: { id: itemId, organizationId, treatmentPlan: { patientId } },
    select: planItemSelect,
  });
}

// The billable total for a patient (optionally scoped to one plan) — sum of
// agreedPrice across items that are actually committed to (accepted /
// in_progress / completed; NOT 'proposed', which hasn't been agreed to yet,
// or 'cancelled'). Used by billing.service.ts to derive the balance due —
// this total is never stored, only computed (CLAUDE.md rule #7).
const BILLABLE_ITEM_STATUSES: PlanItemStatus[] = ["accepted", "in_progress", "completed"];

async function getBillableTotal(organizationId: string, patientId: string, treatmentPlanId?: string) {
  const tenantDb = await getTenantDb(organizationId);
  const result = await tenantDb.treatmentPlanItem.aggregate({
    where: {
      organizationId,
      status: { in: BILLABLE_ITEM_STATUSES },
      treatmentPlan: { patientId, ...(treatmentPlanId && { id: treatmentPlanId }) },
    },
    _sum: { agreedPrice: true },
  });
  return Number(result._sum.agreedPrice ?? 0);
}

// =====================================================================
// Read-only aggregates for the analytics module. "A doctor's plans" means
// plans they created (treatment_plans.created_by).
// =====================================================================

export interface BillableCharge {
  patientId: string;
  chargedAt: Date;
  amount: number;
}

// Every billable item in the org, for org-wide receivables and aging.
async function billableCharges(organizationId: string): Promise<BillableCharge[]> {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.$queryRaw<BillableCharge[]>`
    SELECT p.patient_id::text AS "patientId", i.created_at AS "chargedAt", i.agreed_price::float8 AS amount
    FROM treatment_plan_items i
    JOIN treatment_plans p ON p.id = i.treatment_plan_id
    WHERE i.organization_id = ${uuidParam(organizationId)}
      AND i.status IN ('accepted', 'in_progress', 'completed')`;
}

function doctorSql(doctorId?: string): Prisma.Sql {
  return doctorId ? Prisma.sql`AND p.created_by = ${uuidParam(doctorId)}` : Prisma.empty;
}

function plansCreatedSql(organizationId: string, range: DateRange, doctorId?: string): Prisma.Sql {
  return Prisma.sql`p.organization_id = ${uuidParam(organizationId)} AND ${inRangeSql("p.created_at", range)} ${doctorSql(doctorId)}`;
}

function workCompletedSql(organizationId: string, range: DateRange, doctorId?: string): Prisma.Sql {
  return Prisma.sql`i.organization_id = ${uuidParam(organizationId)} AND i.status = 'completed'
    AND ${inRangeSql("i.completed_at", range)} ${doctorSql(doctorId)}`;
}

// Plans created in range, by plan status and by item status (count + value).
async function planFunnel(organizationId: string, range: DateRange, doctorId?: string) {
  const tenantDb = await getTenantDb(organizationId);
  const [plans, items] = await Promise.all([
    tenantDb.$queryRaw<{ status: TreatmentPlanStatus; count: number }[]>`
      SELECT p.status::text AS status, count(*)::int AS count
      FROM treatment_plans p
      WHERE ${plansCreatedSql(organizationId, range, doctorId)}
      GROUP BY 1`,
    tenantDb.$queryRaw<{ status: PlanItemStatus; count: number; value: number }[]>`
      SELECT i.status::text AS status, count(*)::int AS count, coalesce(sum(i.agreed_price), 0)::float8 AS value
      FROM treatment_plan_items i
      JOIN treatment_plans p ON p.id = i.treatment_plan_id
      WHERE ${plansCreatedSql(organizationId, range, doctorId)}
      GROUP BY 1`,
  ]);
  return {
    plansByStatus: Object.fromEntries(plans.map((r) => [r.status, r.count])) as Partial<Record<TreatmentPlanStatus, number>>,
    itemsByStatus: Object.fromEntries(items.map((r) => [r.status, { count: r.count, value: r.value }])) as Partial<
      Record<PlanItemStatus, { count: number; value: number }>
    >,
  };
}

async function plansByDoctor(organizationId: string, range: DateRange, doctorId?: string) {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.$queryRaw<{ doctorId: string; created: number; accepted: number }[]>`
    SELECT p.created_by::text AS "doctorId",
      count(*)::int AS created,
      count(*) FILTER (WHERE p.status IN ('active', 'completed'))::int AS accepted
    FROM treatment_plans p
    WHERE ${plansCreatedSql(organizationId, range, doctorId)}
    GROUP BY 1`;
}

// Value of plan items completed in range ("production").
async function completedWorkByDoctor(organizationId: string, range: DateRange, doctorId?: string) {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.$queryRaw<{ doctorId: string; items: number; value: number }[]>`
    SELECT p.created_by::text AS "doctorId", count(*)::int AS items, coalesce(sum(i.agreed_price), 0)::float8 AS value
    FROM treatment_plan_items i
    JOIN treatment_plans p ON p.id = i.treatment_plan_id
    WHERE ${workCompletedSql(organizationId, range, doctorId)}
    GROUP BY 1`;
}

async function completedWorkSeries(organizationId: string, period: BucketedRange, doctorId?: string) {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.$queryRaw<{ bucket: string; items: number; value: number }[]>`
    SELECT ${bucketSql("i.completed_at", period.granularity, period.timezone)} AS bucket,
      count(*)::int AS items, coalesce(sum(i.agreed_price), 0)::float8 AS value
    FROM treatment_plan_items i
    JOIN treatment_plans p ON p.id = i.treatment_plan_id
    WHERE ${workCompletedSql(organizationId, period, doctorId)}
    GROUP BY 1`;
}

async function topProcedures(organizationId: string, range: DateRange, doctorId?: string, limit = 10) {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.$queryRaw<{ name: string; count: number; value: number }[]>`
    SELECT coalesce(pr.name, i.custom_procedure_label, 'Unspecified') AS name,
      count(*)::int AS count, coalesce(sum(i.agreed_price), 0)::float8 AS value
    FROM treatment_plan_items i
    JOIN treatment_plans p ON p.id = i.treatment_plan_id
    LEFT JOIN procedures pr ON pr.id = i.procedure_id
    WHERE ${workCompletedSql(organizationId, range, doctorId)}
    GROUP BY 1
    ORDER BY value DESC, count DESC
    LIMIT ${Prisma.raw(String(Math.trunc(limit)))}`;
}

async function planStatusCounts(
  organizationId: string,
  doctorId?: string,
): Promise<Partial<Record<TreatmentPlanStatus, number>>> {
  const tenantDb = await getTenantDb(organizationId);
  const rows = await tenantDb.treatmentPlan.groupBy({
    by: ["status"],
    where: { organizationId, ...(doctorId && { createdById: doctorId }) },
    _count: { _all: true },
  });
  return Object.fromEntries(rows.map((r) => [r.status, r._count._all]));
}

// Proposed plans still waiting on the patient's decision, oldest first.
async function plansAwaitingAcceptance(organizationId: string, limit = 5, doctorId?: string) {
  const tenantDb = await getTenantDb(organizationId);
  const [totals, oldest] = await Promise.all([
    tenantDb.$queryRaw<{ count: number; value: number }[]>`
      SELECT count(DISTINCT p.id)::int AS count, coalesce(sum(i.agreed_price), 0)::float8 AS value
      FROM treatment_plans p
      LEFT JOIN treatment_plan_items i ON i.treatment_plan_id = p.id AND i.status <> 'cancelled'
      WHERE p.organization_id = ${uuidParam(organizationId)} AND p.status = 'proposed' ${doctorSql(doctorId)}`,
    tenantDb.treatmentPlan.findMany({
      where: { organizationId, status: "proposed", ...(doctorId && { createdById: doctorId }) },
      orderBy: { createdAt: "asc" },
      take: limit,
      select: {
        id: true,
        createdAt: true,
        patient: { select: { id: true, firstName: true, lastName: true, phone: true } },
        createdBy: { select: { id: true, firstName: true, lastName: true } },
        items: { where: { status: { not: "cancelled" } }, select: { agreedPrice: true } },
      },
    }),
  ]);
  return {
    count: totals[0]?.count ?? 0,
    value: totals[0]?.value ?? 0,
    oldest: oldest.map(({ items, ...plan }) => ({
      ...plan,
      value: items.reduce((sum, item) => sum + Number(item.agreedPrice), 0),
    })),
  };
}

export const treatmentService = {
  listProcedureCatalog,
  createProcedureCatalogEntry,
  createTreatmentPlan,
  listTreatmentPlans,
  findTreatmentPlanById,
  updateTreatmentPlan,
  addPlanItem,
  updatePlanItem,
  bookPhaseAppointment,
  listPlanItemsForTooth,
  findPlanItemForPatient,
  getBillableTotal,
  billableCharges,
  planFunnel,
  plansByDoctor,
  completedWorkByDoctor,
  completedWorkSeries,
  topProcedures,
  planStatusCounts,
  plansAwaitingAcceptance,
};
