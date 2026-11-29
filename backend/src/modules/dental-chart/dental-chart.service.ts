import { ChartEntryStatus, Prisma } from "@/generated/tenant-client";
import { getTenantDb } from "@/lib/tenant-db";
import { AppError } from "@/middlewares/error-handler";
import { rethrowAsAppError } from "@/lib/prisma-errors";
import { auditService } from "@/modules/audit/audit.service";
import { clinicalService } from "@/modules/clinical/clinical.service";
import { treatmentService } from "@/modules/treatment/treatment.service";

const chartEntrySelect = {
  id: true,
  organizationId: true,
  patientId: true,
  encounterId: true,
  toothNumber: true,
  surface: true,
  condition: true,
  status: true,
  diagnosisId: true,
  treatmentPlanItemId: true,
  supersededBy: true,
  recordedById: true,
  recordedAt: true,
} satisfies Prisma.DentalChartEntrySelect;

// The current chart — every entry not yet superseded. Optionally narrowed
// to one tooth. This is a plain WHERE, not the partial index doing
// anything special from the app's point of view; the index just makes it
// fast (see idx_chart_current in the migration).
async function getCurrentChart(patientId: string, organizationId: string, tooth?: string) {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.dentalChartEntry.findMany({
    where: {
      patientId,
      organizationId,
      supersededBy: null,
      ...(tooth && { toothNumber: tooth }),
    },
    select: chartEntrySelect,
    orderBy: { toothNumber: "asc" },
  });
}

interface AddChartEntryInput {
  toothNumber: string;
  surface?: "mesial" | "distal" | "occlusal" | "buccal" | "lingual" | "incisal" | "whole";
  condition: string;
  status?: ChartEntryStatus;
  encounterId?: string;
  diagnosisId?: string;
  treatmentPlanItemId?: string;
  supersedes?: string;
}

// Append-only (CLAUDE.md rule #6): a correction is always a NEW row. The
// only write ever made to an EXISTING dental_chart_entries row is setting
// its supersededBy pointer here — never condition/status/surface, and
// never a DELETE.
async function addChartEntry(
  patientId: string,
  organizationId: string,
  recordedById: string,
  input: AddChartEntryInput,
) {
  const tenantDb = await getTenantDb(organizationId);

  const patient = await tenantDb.patient.findFirst({ where: { id: patientId, organizationId, deletedAt: null } });
  if (!patient) {
    throw new AppError("Patient not found in this organization", 404);
  }

  const prior = input.supersedes
    ? await tenantDb.dentalChartEntry.findFirst({ where: { id: input.supersedes, patientId, organizationId } })
    : null;
  if (input.supersedes) {
    if (!prior) {
      throw new AppError("The chart entry being superseded was not found for this patient", 404);
    }
    if (prior.supersededBy) {
      throw new AppError("That chart entry has already been superseded by a later entry", 409);
    }
  }

  return tenantDb
    .$transaction(async (tx) => {
      const created = await tx.dentalChartEntry.create({
        data: {
          organizationId,
          patientId,
          encounterId: input.encounterId,
          toothNumber: input.toothNumber,
          surface: input.surface,
          condition: input.condition,
          status: input.status,
          diagnosisId: input.diagnosisId,
          treatmentPlanItemId: input.treatmentPlanItemId,
          recordedById,
        },
        select: chartEntrySelect,
      });

      if (prior) {
        await tx.dentalChartEntry.update({
          where: { id: prior.id },
          data: { supersededBy: created.id },
        });
        await auditService.record(tx, {
          organizationId,
          actorId: recordedById,
          action: "dental_chart.correction",
          entityType: "dental_chart_entry",
          entityId: created.id,
          patientId,
          changes: auditService.diff(prior, created, ["toothNumber", "surface", "condition", "status"]),
          metadata: { supersedes: prior.id },
        });
      }

      return created;
    })
    .catch(rethrowAsAppError);
}

// The "Existing History" step from the reference odontogram flow — a read
// across findings/diagnoses/chart entries/treatment plan items for one
// tooth, each owned by its own module and reached through its exported
// service functions (CLAUDE.md rule #11), not a duplicated log table.
async function getToothHistory(patientId: string, organizationId: string, toothNumber: string) {
  const tenantDb = await getTenantDb(organizationId);
  const patient = await tenantDb.patient.findFirst({ where: { id: patientId, organizationId, deletedAt: null } });
  if (!patient) {
    throw new AppError("Patient not found in this organization", 404);
  }

  const [findings, diagnoses, chartEntries, planItems] = await Promise.all([
    clinicalService.listFindingsForTooth(patientId, organizationId, toothNumber),
    clinicalService.listDiagnosesForTooth(patientId, organizationId, toothNumber),
    tenantDb.dentalChartEntry.findMany({
      where: { patientId, organizationId, toothNumber },
      select: chartEntrySelect,
      orderBy: { recordedAt: "asc" },
    }),
    treatmentService.listPlanItemsForTooth(patientId, organizationId, toothNumber),
  ]);

  const timeline = [
    ...findings.map((f) => ({ kind: "finding" as const, at: f.recordedAt, detail: f })),
    ...diagnoses.map((d) => ({ kind: "diagnosis" as const, at: d.recordedAt, detail: d })),
    ...chartEntries.map((c) => ({ kind: "chart_entry" as const, at: c.recordedAt, detail: c })),
    ...planItems.map((p) => ({ kind: "treatment_plan_item" as const, at: p.createdAt, detail: p })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());

  return timeline;
}

export const dentalChartService = {
  getCurrentChart,
  addChartEntry,
  getToothHistory,
};
