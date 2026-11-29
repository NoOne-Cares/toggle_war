import { PricingUnit, PrismaClient as TenantPrismaClient } from "@/generated/tenant-client";
import { controlDb } from "@/lib/control-prisma";
import { env } from "@/config/env";
import { redis } from "@/lib/redis";
import { cache } from "@/lib/cache";

// Global diagnosis + procedure reference catalog (organizationId = null rows —
// see the "System-wide catalog" comment on DiagnosisCategory in
// prisma/tenant/schema.prisma). Sourced from the practice's standard
// diagnosis/treatment list. Every org sees these plus whatever it adds on
// top via POST /diagnoses and POST /procedures.

const DIAGNOSES: string[] = [
  "Dental caries",
  "Pulpitis",
  "Pulp necrosis",
  "Apical periodontitis",
  "Periapical abscess",
  "Periodontal disease",
  "Gingivitis",
  "Periodontitis",
  "Gingival recession",
  "Gingival enlargement",
  "Dental abscess",
  "Pericoronitis",
  "Dry socket",
  "Tooth fracture",
  "Cracked tooth",
  "Tooth erosion",
  "Tooth abrasion",
  "Tooth attrition",
  "Tooth sensitivity",
  "Tooth discoloration",
  "Enamel hypoplasia",
  "Enamel hypomineralization",
  "Fluorosis",
  "Developmental dental anomalies",
  "Impacted teeth",
  "Supernumerary teeth",
  "Missing teeth",
  "Malocclusion",
  "Bruxism",
  "Temporomandibular disorders",
  "Oral ulcers",
  "Aphthous ulcers",
  "Candidiasis",
  "Herpes simplex lesions",
  "Oral lichen planus",
  "Leukoplakia",
  "Erythroplakia",
  "Oral potentially malignant disorders",
  "Oral cancer",
  "Salivary gland disorders",
  "Xerostomia",
  "Sialadenitis",
  "Sialolithiasis",
  "Geographic tongue",
  "Fissured tongue",
  "Hairy tongue",
  "Burning mouth syndrome",
  "Halitosis",
  "Oral manifestations of diabetes",
  "Oral manifestations of anemia",
  "Oral manifestations of nutritional deficiencies",
  "Oral manifestations of immune disorders",
  "Oral manifestations of systemic diseases",
  "Oral cysts",
  "Odontogenic tumors",
  "Benign oral tumors",
  "Jaw tumors",
  "Jaw cysts",
  "Oral infections",
  "Facial/dental pain",
  "Tooth wear",
  "Bone loss",
  "Alveolar bone disorders",
  "Orofacial developmental abnormalities",
];

// Category name -> [procedures, requiresTooth]. requiresTooth is false for
// exam/imaging/full-arch/appliance/admin categories that aren't recorded
// against a single tooth; true for restorative/surgical work that is.
const PROCEDURE_CATEGORIES: Array<{ name: string; requiresTooth: boolean; items: string[] }> = [
  {
    name: "Diagnostic",
    requiresTooth: false,
    items: [
      "Comprehensive oral exam",
      "Periodic oral exam",
      "Limited/problem-focused exam",
      "Emergency exam",
      "Periodontal evaluation",
      "Pediatric exam",
      "Oral cancer screening",
      "Caries risk assessment",
      "Consultation / second opinion",
    ],
  },
  {
    name: "X-Rays / Imaging",
    requiresTooth: false,
    items: [
      "Bitewing X-rays",
      "Periapical X-rays",
      "Panoramic X-ray",
      "Full mouth series (FMX)",
      "Occlusal X-ray",
      "Cephalometric X-ray",
      "CBCT / 3D scan",
      "Intraoral photos",
      "Study models / digital scans",
    ],
  },
  {
    name: "Preventive (Prophy / Fluoride)",
    requiresTooth: false,
    items: [
      "Adult prophylaxis",
      "Child prophylaxis",
      "Fluoride varnish",
      "Fluoride gel/foam treatment",
      "Silver diamine fluoride",
      "Oral hygiene instruction",
      "Nutritional / diet counseling",
      "Tobacco cessation counseling",
    ],
  },
  {
    name: "Perio / SRP",
    requiresTooth: true,
    items: [
      "Scaling and root planing (per quadrant)",
      "Full mouth debridement",
      "Periodontal maintenance",
      "Localized antibiotic delivery",
      "Gingivectomy",
      "Gingivoplasty",
      "Crown lengthening",
      "Flap surgery",
      "Osseous surgery",
      "Gingival graft (free / connective tissue)",
      "Bone graft (perio)",
      "Guided tissue regeneration",
      "Frenectomy",
      "Pocket reduction surgery",
      "Splinting",
    ],
  },
  {
    name: "Space Maintainers",
    requiresTooth: true,
    items: [
      "Fixed unilateral space maintainer",
      "Fixed bilateral space maintainer",
      "Removable space maintainer",
      "Recementation of space maintainer",
      "Space maintainer removal",
    ],
  },
  {
    name: "Sealants / Preventive Restorations",
    requiresTooth: true,
    items: ["Sealant", "Preventive resin restoration"],
  },
  {
    name: "Composite (Tooth-Colored) Fillings",
    requiresTooth: true,
    items: [
      "Anterior composite (1-4+ surfaces)",
      "Posterior composite (1-4+ surfaces)",
      "Composite bonding",
      "Diastema closure",
      "Class V restoration",
      "Glass ionomer restoration",
      "Resin-modified glass ionomer",
      "Sedative/temporary filling",
      "Core buildup with composite",
    ],
  },
  {
    name: "Amalgam Fillings",
    requiresTooth: true,
    items: ["Amalgam 1 surface", "Amalgam 2 surfaces", "Amalgam 3 surfaces", "Amalgam 4+ surfaces"],
  },
  {
    name: "Crowns",
    requiresTooth: true,
    items: [
      "Porcelain-fused-to-metal crown",
      "Full porcelain / ceramic crown",
      "Zirconia crown",
      "Full cast metal crown",
      "Stainless steel crown",
      "Temporary / provisional crown",
      "Recementation of crown",
      "Crown repair",
      "Crown removal",
    ],
  },
  {
    name: "Build-Ups / Posts",
    requiresTooth: true,
    items: ["Core buildup", "Prefabricated post and core", "Cast post and core", "Pin retention"],
  },
  {
    name: "Extractions",
    requiresTooth: true,
    items: [
      "Simple extraction",
      "Surgical extraction",
      "Erupted tooth removal",
      "Impacted tooth removal (soft tissue)",
      "Impacted tooth removal (partial bony)",
      "Impacted tooth removal (full bony)",
      "Wisdom tooth removal",
      "Root tip removal",
      "Alveoloplasty",
      "Socket preservation (ridge graft)",
      "Biopsy",
      "Incision and drainage",
      "Removal of cyst / lesion",
      "Exposure of impacted tooth",
      "Tooth reimplantation / splinting",
      "Torus removal",
      "Suture removal",
    ],
  },
  {
    name: "Bridge (Abutment and Pontic)",
    requiresTooth: true,
    items: [
      "Bridge abutment crown",
      "Bridge pontic",
      "Resin-bonded (Maryland) bridge",
      "Cantilever bridge",
      "Implant-supported bridge",
      "Temporary bridge",
      "Bridge recementation",
      "Bridge repair",
    ],
  },
  {
    name: "Inlay / Onlay",
    requiresTooth: true,
    items: [
      "Ceramic inlay",
      "Ceramic onlay",
      "Gold inlay",
      "Gold onlay",
      "Composite inlay/onlay",
      "Recementation of inlay/onlay",
    ],
  },
  {
    name: "Veneers",
    requiresTooth: true,
    items: [
      "Porcelain veneer",
      "Composite veneer (direct)",
      "Composite veneer (indirect)",
      "Veneer recementation",
      "Veneer repair",
    ],
  },
  {
    name: "Nightguards / Appliances",
    requiresTooth: false,
    items: [
      "Occlusal guard (nightguard)",
      "Occlusal guard adjustment",
      "Occlusal guard repair",
      "Sports mouthguard",
      "Snoring / sleep apnea appliance",
      "TMJ splint",
      "Occlusal adjustment",
    ],
  },
  {
    name: "Root Canal",
    requiresTooth: true,
    items: [
      "Root canal, anterior",
      "Root canal, premolar",
      "Root canal, molar",
      "Retreatment of root canal",
      "Apicoectomy",
      "Retrograde filling",
      "Root amputation",
      "Hemisection",
      "Internal bleaching (non-vital)",
    ],
  },
  {
    name: "Pulp Procedures",
    requiresTooth: true,
    items: [
      "Pulpotomy",
      "Pulpectomy",
      "Pulpal debridement",
      "Direct pulp cap",
      "Indirect pulp cap",
      "Apexification",
      "Apexogenesis",
      "Regenerative endodontics",
      "Pulp vitality testing",
    ],
  },
  {
    name: "Dentures",
    requiresTooth: false,
    items: [
      "Complete upper denture",
      "Complete lower denture",
      "Immediate denture",
      "Overdenture",
      "Implant-retained denture",
      "Denture adjustment",
      "Denture repair",
      "Denture duplication",
      "Tissue conditioning",
      "Denture tooth replacement",
    ],
  },
  {
    name: "Partial Dentures",
    requiresTooth: false,
    items: [
      "Acrylic partial denture",
      "Cast metal partial denture",
      "Flexible partial denture",
      "Interim / flipper partial",
      "Partial denture adjustment",
      "Partial denture repair",
      "Clasp repair / replacement",
    ],
  },
  {
    name: "Relines / Rebase",
    requiresTooth: false,
    items: ["Chairside reline", "Laboratory reline", "Rebase", "Soft reline"],
  },
  {
    name: "Implants",
    requiresTooth: true,
    items: [
      "Implant placement",
      "Implant abutment",
      "Implant crown",
      "Implant-supported denture",
      "Healing abutment",
      "Sinus lift",
      "Bone graft",
      "Ridge augmentation",
      "Guided bone regeneration",
      "Peri-implantitis treatment",
      "Implant removal",
      "Implant maintenance",
    ],
  },
  {
    name: "Orthodontics",
    requiresTooth: false,
    items: [
      "Traditional braces",
      "Ceramic braces",
      "Lingual braces",
      "Clear aligners",
      "Retainers (fixed / removable)",
      "Interceptive orthodontics",
      "Palatal expander",
      "Orthodontic adjustment",
      "Braces removal",
      "Ortho retention",
    ],
  },
  {
    name: "Pediatric",
    requiresTooth: true,
    items: [
      "Primary tooth filling",
      "Space maintainer",
      "Sealants",
      "Fluoride treatment",
      "Habit appliance",
      "Behavior management",
      "Natal tooth removal",
    ],
  },
  {
    name: "Whitening / Cosmetic",
    requiresTooth: false,
    items: [
      "In-office whitening",
      "Take-home whitening trays",
      "Internal bleaching",
      "Enamel microabrasion",
      "Tooth contouring / reshaping",
      "Gum contouring",
      "Smile makeover",
      "Bonding",
    ],
  },
  {
    name: "Oral Surgery / Other",
    requiresTooth: true,
    items: [
      "Operculectomy",
      "Tori removal",
      "TMJ treatment",
      "Oral lesion excision",
      "Fracture stabilization",
      "Post-operative care / dry socket treatment",
      "Suturing",
    ],
  },
  {
    name: "Emergency / Palliative",
    requiresTooth: true,
    items: [
      "Palliative treatment of dental pain",
      "Temporary filling",
      "Recementation of crown/bridge",
      "Drainage of abscess",
      "Dry socket treatment",
      "Trauma management",
    ],
  },
  {
    name: "Anesthesia / Sedation",
    requiresTooth: false,
    items: ["Local anesthesia", "Nitrous oxide", "Oral sedation", "IV sedation", "General anesthesia"],
  },
  {
    name: "Medications / Products",
    requiresTooth: false,
    items: [
      "Prescription medications",
      "Antibiotics",
      "Chlorhexidine rinse",
      "Prescription fluoride toothpaste",
      "Desensitizing agents",
      "Toothbrushes / floss / interdental aids",
      "Whitening products",
      "Night guard / retainer cases",
    ],
  },
  {
    name: "Other / Administrative",
    requiresTooth: false,
    items: [
      "Missing tooth documentation",
      "Watch (monitor) areas",
      "Common conditions notation",
      "Desensitization",
      "Occlusal analysis",
      "Case presentation",
      "Broken appointment / no-show entry",
      "General note",
    ],
  },
];

// What each built-in procedure's price is FOR, when not a single tooth
// (Procedure.pricingUnit). Kept in step with the add_item_scope migration,
// which applies the same values to databases seeded before it existed.
const PRICING_UNIT_BY_NAME: Record<string, PricingUnit> = {
  "Scaling and root planing (per quadrant)": "quadrant",
  ...Object.fromEntries(
    [
      "Complete upper denture", "Complete lower denture", "Immediate denture", "Overdenture",
      "Implant-retained denture", "Implant-supported denture",
      "Acrylic partial denture", "Cast metal partial denture", "Flexible partial denture",
      "Interim / flipper partial",
      "Chairside reline", "Laboratory reline", "Rebase", "Soft reline",
      "Occlusal guard (nightguard)", "Sports mouthguard", "Snoring / sleep apnea appliance", "TMJ splint",
      "Take-home whitening trays", "Retainers (fixed / removable)", "Palatal expander",
    ].map((name) => [name, "arch" as const]),
  ),
  ...Object.fromEntries(
    [
      "Comprehensive oral exam", "Periodic oral exam", "Limited/problem-focused exam", "Emergency exam",
      "Periodontal evaluation", "Pediatric exam", "Oral cancer screening", "Caries risk assessment",
      "Consultation / second opinion",
      "Panoramic X-ray", "Full mouth series (FMX)", "Cephalometric X-ray", "CBCT / 3D scan",
      "Intraoral photos", "Study models / digital scans",
      "Adult prophylaxis", "Child prophylaxis", "Fluoride varnish", "Fluoride gel/foam treatment",
      "Oral hygiene instruction", "Nutritional / diet counseling", "Tobacco cessation counseling",
      "Full mouth debridement", "Periodontal maintenance",
      "Traditional braces", "Ceramic braces", "Lingual braces", "Clear aligners",
      "Interceptive orthodontics", "Orthodontic adjustment", "Braces removal", "Ortho retention",
      "In-office whitening", "Smile makeover", "Fluoride treatment", "Behavior management",
    ].map((name) => [name, "mouth" as const]),
  ),
};

function clientFor(databaseUrl: string): TenantPrismaClient {
  return new TenantPrismaClient({ datasources: { db: { url: databaseUrl } } });
}

async function seedTenantDatabase(databaseUrl: string): Promise<void> {
  const tenantDb = clientFor(databaseUrl);
  try {
    for (const name of DIAGNOSES) {
      // Prisma's composite-unique `where` rejects a literal null for
      // organizationId (even though the DB index itself allows it), so we
      // can't use upsert() here directly — look up by the nullable field
      // with findFirst, then create/skip.
      const existing = await tenantDb.diagnosis.findFirst({ where: { organizationId: null, name } });
      if (!existing) {
        await tenantDb.diagnosis.create({ data: { name } });
      }
    }

    for (const category of PROCEDURE_CATEGORIES) {
      const savedCategory = await tenantDb.procedureCategory.upsert({
        where: { name: category.name },
        update: {},
        create: { name: category.name },
      });

      for (const name of category.items) {
        const pricingUnit = PRICING_UNIT_BY_NAME[name] ?? "tooth";
        const existing = await tenantDb.procedure.findFirst({ where: { organizationId: null, name } });
        if (existing) {
          await tenantDb.procedure.update({
            where: { id: existing.id },
            data: { categoryId: savedCategory.id, requiresTooth: category.requiresTooth, pricingUnit },
          });
        } else {
          await tenantDb.procedure.create({
            data: { name, categoryId: savedCategory.id, requiresTooth: category.requiresTooth, pricingUnit },
          });
        }
      }
    }
  } finally {
    await tenantDb.$disconnect();
  }
}

async function main() {
  const organizations = await controlDb.organization.findMany({ select: { databaseUrl: true } });
  const databaseUrls = new Set<string>([env.defaultTenantDatabaseUrl, ...organizations.map((o) => o.databaseUrl)]);

  const skipped: string[] = [];
  for (const databaseUrl of databaseUrls) {
    const label = new URL(databaseUrl).pathname;
    console.log(`Seeding clinical catalog into ${label}...`);
    try {
      await seedTenantDatabase(databaseUrl);
    } catch (err) {
      // An organization row can point at a database that was since dropped
      // (e.g. a purged/orphaned org) — skip it rather than aborting the
      // whole run, since every other tenant DB still needs seeding.
      if (err instanceof Error && /does not exist/i.test(err.message)) {
        console.warn(`  Skipped ${label}: database does not exist.`);
        skipped.push(label);
        continue;
      }
      throw err;
    }
  }

  console.log(
    `Done. Seeded ${DIAGNOSES.length} diagnoses and ${PROCEDURE_CATEGORIES.reduce((n, c) => n + c.items.length, 0)} procedures across ${databaseUrls.size - skipped.length} database(s).`,
  );
  if (skipped.length > 0) {
    console.warn(`Skipped ${skipped.length} database(s) that no longer exist: ${skipped.join(", ")}`);
  }

  // Global (organizationId null) rows show up in every org's cached catalog.
  await cache.delByPrefix("cache:catalog:");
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
