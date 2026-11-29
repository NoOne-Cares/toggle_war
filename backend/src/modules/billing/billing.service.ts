import { PaymentMethod, PaymentType, Prisma } from "@/generated/tenant-client";
import { getTenantDb } from "@/lib/tenant-db";
import { AppError } from "@/middlewares/error-handler";
import { rethrowAsAppError } from "@/lib/prisma-errors";
import { treatmentService } from "@/modules/treatment/treatment.service";
import { labService } from "@/modules/lab/lab.service";
import { auditService } from "@/modules/audit/audit.service";
import { BucketedRange, DateRange, bucketSql, inRangeSql, uuidParam } from "@/lib/date-buckets";

const paymentSelect = {
  id: true,
  organizationId: true,
  patientId: true,
  treatmentPlanId: true,
  type: true,
  method: true,
  amount: true,
  notes: true,
  recordedById: true,
  recordedAt: true,
} satisfies Prisma.PaymentSelect;

interface RecordPaymentInput {
  treatmentPlanId?: string;
  type?: PaymentType;
  method?: PaymentMethod;
  amount: number;
  notes?: string;
}

// Append-only, same as AppointmentStatusHistory/DentalChartEntry (see
// CLAUDE.md rule #6's spirit extended to financial records here) — a
// mistaken payment is corrected with an offsetting `type: "refund"` row,
// never an UPDATE/DELETE of the original. There is deliberately no
// update/delete on this service.
async function recordPayment(
  organizationId: string,
  patientId: string,
  recordedById: string,
  input: RecordPaymentInput,
) {
  const tenantDb = await getTenantDb(organizationId);

  const patient = await tenantDb.patient.findFirst({ where: { id: patientId, organizationId, deletedAt: null } });
  if (!patient) {
    throw new AppError("Patient not found in this organization", 404);
  }

  if (input.treatmentPlanId) {
    const plan = await tenantDb.treatmentPlan.findFirst({
      where: { id: input.treatmentPlanId, organizationId, patientId },
    });
    if (!plan) {
      throw new AppError("Treatment plan not found for this patient", 404);
    }
  }

  return tenantDb
    .$transaction(async (tx) => {
      const payment = await tx.payment.create({
        data: {
          organizationId,
          patientId,
          treatmentPlanId: input.treatmentPlanId,
          type: input.type,
          method: input.method,
          amount: input.amount,
          notes: input.notes,
          recordedById,
        },
        select: paymentSelect,
      });
      await auditService.record(tx, {
        organizationId,
        actorId: recordedById,
        action: payment.type === "refund" ? "refund.record" : "payment.record",
        entityType: "payment",
        entityId: payment.id,
        patientId,
        metadata: { amount: payment.amount, method: payment.method, treatmentPlanId: payment.treatmentPlanId },
      });
      return payment;
    })
    .catch(rethrowAsAppError);
}

async function listPayments(organizationId: string, patientId: string, treatmentPlanId?: string) {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.payment.findMany({
    where: { organizationId, patientId, ...(treatmentPlanId && { treatmentPlanId }) },
    select: paymentSelect,
    orderBy: { recordedAt: "desc" },
  });
}

// Balance is always DERIVED, never stored (CLAUDE.md rule #7: "total −
// payments + refunds") — computed fresh from billable treatment plan items
// (via treatmentService, not this module reaching into that table directly —
// rule #11) and this patient's payment ledger, every time it's asked for.
async function getBalance(organizationId: string, patientId: string, treatmentPlanId?: string) {
  const tenantDb = await getTenantDb(organizationId);
  const patient = await tenantDb.patient.findFirst({ where: { id: patientId, organizationId, deletedAt: null } });
  if (!patient) {
    throw new AppError("Patient not found in this organization", 404);
  }

  // Lab work (lab_cases.patient_charge) is billed alongside treatment plan
  // items — asked of the lab module rather than read here directly (rule #11).
  const [treatmentCharged, labCharged, payments] = await Promise.all([
    treatmentService.getBillableTotal(organizationId, patientId, treatmentPlanId),
    labService.getBillableTotal(organizationId, patientId, treatmentPlanId),
    listPayments(organizationId, patientId, treatmentPlanId),
  ]);
  const totalCharged = treatmentCharged + labCharged;

  const totalPaid = payments.filter((p) => p.type === "payment").reduce((sum, p) => sum + Number(p.amount), 0);
  const totalRefunded = payments.filter((p) => p.type === "refund").reduce((sum, p) => sum + Number(p.amount), 0);
  const balanceDue = totalCharged - totalPaid + totalRefunded;

  return { treatmentCharged, labCharged, totalCharged, totalPaid, totalRefunded, balanceDue };
}

// =====================================================================
// Read-only aggregates for the analytics module, scoped by recordedAt.
// =====================================================================

export interface MoneyFlow {
  paid: number;
  refunded: number;
}

function addFlow(flow: MoneyFlow, type: PaymentType, amount: number) {
  if (type === "payment") flow.paid += amount;
  else flow.refunded += amount;
}

function recordedWithin(range?: DateRange): Prisma.PaymentWhereInput {
  return range ? { recordedAt: { gte: range.from, lt: range.to } } : {};
}

async function collectionTotals(organizationId: string, range: DateRange): Promise<MoneyFlow & { transactions: number }> {
  const tenantDb = await getTenantDb(organizationId);
  const rows = await tenantDb.payment.groupBy({
    by: ["type"],
    where: { organizationId, ...recordedWithin(range) },
    _sum: { amount: true },
    _count: { _all: true },
  });
  const totals = { paid: 0, refunded: 0, transactions: 0 };
  for (const row of rows) {
    addFlow(totals, row.type, Number(row._sum.amount ?? 0));
    totals.transactions += row._count._all;
  }
  return totals;
}

async function collectionsByMethod(organizationId: string, range: DateRange): Promise<Record<string, MoneyFlow>> {
  const tenantDb = await getTenantDb(organizationId);
  const rows = await tenantDb.payment.groupBy({
    by: ["method", "type"],
    where: { organizationId, ...recordedWithin(range) },
    _sum: { amount: true },
  });
  const byMethod: Record<string, MoneyFlow> = {};
  for (const row of rows) {
    byMethod[row.method] ??= { paid: 0, refunded: 0 };
    addFlow(byMethod[row.method], row.type, Number(row._sum.amount ?? 0));
  }
  return byMethod;
}

async function collectionsSeries(organizationId: string, period: BucketedRange) {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.$queryRaw<{ bucket: string; paid: number; refunded: number }[]>`
    SELECT ${bucketSql("recorded_at", period.granularity, period.timezone)} AS bucket,
      coalesce(sum(amount) FILTER (WHERE type = 'payment'), 0)::float8 AS paid,
      coalesce(sum(amount) FILTER (WHERE type = 'refund'), 0)::float8 AS refunded
    FROM payments
    WHERE organization_id = ${uuidParam(organizationId)} AND ${inRangeSql("recorded_at", period)}
    GROUP BY 1`;
}

// All-time when `range` is omitted — used for org-wide receivables.
async function flowsByPatient(organizationId: string, range?: DateRange): Promise<Map<string, MoneyFlow>> {
  const tenantDb = await getTenantDb(organizationId);
  const rows = await tenantDb.payment.groupBy({
    by: ["patientId", "type"],
    where: { organizationId, ...recordedWithin(range) },
    _sum: { amount: true },
  });
  const byPatient = new Map<string, MoneyFlow>();
  for (const row of rows) {
    const flow = byPatient.get(row.patientId) ?? { paid: 0, refunded: 0 };
    addFlow(flow, row.type, Number(row._sum.amount ?? 0));
    byPatient.set(row.patientId, flow);
  }
  return byPatient;
}

export const billingService = {
  recordPayment,
  listPayments,
  getBalance,
  collectionTotals,
  collectionsByMethod,
  collectionsSeries,
  flowsByPatient,
};
