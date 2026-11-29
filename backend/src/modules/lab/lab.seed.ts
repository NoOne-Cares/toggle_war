import { LabTreatmentType, PrismaClient as TenantPrismaClient } from "@/generated/tenant-client";
import { cache, cacheKeys } from "@/lib/cache";

// Starter lab item catalog, from the Dental Lab Case – Doctor Selection
// Guide section 2 ("Lab item dropdown"). Seeded as ORG-OWNED rows (not
// global organizationId-null rows like the procedure catalog) so each org
// can set its own basePrice, rename, or deactivate any of them — see the
// LabItem comment in prisma/tenant/schema.prisma. No prices are seeded:
// basePrice stays null until the org sets one.
export const STARTER_LAB_ITEMS: Record<LabTreatmentType, string[]> = {
  crown: [
    "Monolithic zirconia crown",
    "Layered zirconia crown",
    "PFM crown (base metal)",
    "PFM crown (noble metal)",
    "Lithium disilicate (e.max) crown",
    "Full cast metal crown",
    "Resin/PMMA crown",
  ],
  bridge: [
    "Zirconia bridge",
    "PFM bridge",
    "e.max bridge (short span)",
    "Full cast metal bridge",
    "Resin-bonded (Maryland) bridge",
    "Cantilever bridge",
  ],
  veneer: ["e.max veneer", "Feldspathic porcelain veneer", "Lab-made composite veneer"],
  inlay_onlay: ["e.max inlay/onlay", "Zirconia inlay/onlay", "Gold inlay/onlay", "Composite inlay/onlay"],
  post_core: ["Cast metal post and core", "Fibre post with composite core", "Zirconia post and core"],
  complete_denture: [
    "Conventional complete denture",
    "Immediate denture",
    "Overdenture",
    "Duplicate denture",
    "Interim denture",
  ],
  partial_denture: [
    "Acrylic partial denture",
    "Cast metal (Co-Cr) framework partial",
    "Flexible (thermoplastic) partial",
    "Interim partial denture",
  ],
  implant_crown: [
    "Zirconia crown on Ti-base",
    "Screw-retained implant crown",
    "Cement-retained crown on custom abutment",
    "PFM crown on implant",
    "Custom abutment (Ti or zirconia)",
  ],
  implant_bridge: ["Screw-retained implant bridge", "Cement-retained implant bridge"],
  implant_supported: [
    "Implant overdenture",
    "Bar overdenture",
    "Fixed full-arch (hybrid) prosthesis",
    "Full-arch zirconia",
  ],
  night_guard: ["Hard acrylic night guard", "Soft (EVA) night guard", "Dual-laminate night guard", "Occlusal splint"],
  retainer: ["Hawley retainer", "Vacuum-formed (Essix) retainer", "Fixed bonded lingual retainer"],
  aligner: ["Aligner set", "Aligner refinement set", "Replacement aligner"],
  surgical_guide: ["Tooth-supported surgical guide", "Mucosa-supported surgical guide", "Bone-supported surgical guide"],
  temporary: ["PMMA temporary", "Bis-acryl temporary", "Acrylic temporary", "3D-printed temporary"],
  repair_reline: [
    "Denture base repair",
    "Tooth addition",
    "Clasp repair/addition",
    "Soldering/framework repair",
    "Polishing/refinishing",
    "Hard reline (lab-processed)",
    "Soft reline",
    "Rebase",
  ],
  other: ["Space maintainer", "Habit-breaking appliance"],
};

// Idempotent — skipDuplicates on the (organization_id, name) unique index,
// so re-running (e.g. the backfill script) never duplicates or overwrites an
// org's edited items.
export async function seedOrganizationLabItems(tenantDb: TenantPrismaClient, organizationId: string) {
  const data = Object.entries(STARTER_LAB_ITEMS).flatMap(([treatmentType, names]) =>
    names.map((name) => ({ organizationId, treatmentType: treatmentType as LabTreatmentType, name })),
  );
  const { count } = await tenantDb.labItem.createMany({ data, skipDuplicates: true });
  if (count > 0) await cache.del(cacheKeys.labItems(organizationId));
  return count;
}
