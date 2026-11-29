import { PrismaClient as TenantPrismaClient } from "@/generated/tenant-client";

// Hard-deletes every org-scoped row from a (shared) tenant database, in
// FK-safe order. The only automatic caller is the instant-demo
// cleanup (demo-organization.service.ts); anything else is a deliberate, manual
// wipe. For an org on its own dedicated database, dropping the whole
// database (see scripts/separate-tenant-database.ts's dropTenantDatabase)
// is used instead of this — this function is only for orgs still living in
// the shared tenant database, where other orgs' rows must be left alone.
export async function purgeTenantData(tenantDb: TenantPrismaClient, organizationId: string): Promise<void> {
  // audit_logs' append-only trigger only permits DELETE with this flag set.
  await tenantDb.$transaction([
    tenantDb.$executeRaw`SELECT set_config('app.audit_purge', 'on', true)`,
    tenantDb.auditLog.deleteMany({ where: { organizationId } }),
  ]);
  await tenantDb.labPayment.deleteMany({ where: { organizationId } });
  await tenantDb.labCaseStatusHistory.deleteMany({ where: { labCase: { organizationId } } });
  await tenantDb.labCase.deleteMany({ where: { organizationId } });
  await tenantDb.labCaseCounter.deleteMany({ where: { organizationId } });
  await tenantDb.lab.deleteMany({ where: { organizationId } });
  await tenantDb.labItem.deleteMany({ where: { organizationId } });
  await tenantDb.dentalChartEntry.deleteMany({ where: { organizationId } });
  await tenantDb.treatmentItemImage.deleteMany({ where: { organizationId } });
  await tenantDb.payment.deleteMany({ where: { organizationId } });
  await tenantDb.treatmentPlanItem.deleteMany({ where: { organizationId } });
  await tenantDb.treatmentPlan.deleteMany({ where: { organizationId } });
  await tenantDb.toothDiagnosis.deleteMany({ where: { organizationId } });
  await tenantDb.toothFinding.deleteMany({ where: { organizationId } });
  await tenantDb.clinicalEncounter.deleteMany({ where: { organizationId } });
  await tenantDb.appointmentStatusHistory.deleteMany({ where: { appointment: { organizationId } } });
  await tenantDb.appointment.deleteMany({ where: { organizationId } });
  await tenantDb.patient.deleteMany({ where: { organizationId } });
  await tenantDb.finding.deleteMany({ where: { organizationId } });
  await tenantDb.diagnosis.deleteMany({ where: { organizationId } });
  await tenantDb.procedure.deleteMany({ where: { organizationId } });
  await tenantDb.userSession.deleteMany({ where: { organizationId } });
  await tenantDb.invite.deleteMany({ where: { organizationId } });
  await tenantDb.user.deleteMany({ where: { organizationId } }); // cascades user_roles
  await tenantDb.role.deleteMany({ where: { organizationId } }); // cascades role_permissions
}
