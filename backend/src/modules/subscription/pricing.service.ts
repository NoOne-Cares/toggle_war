import { Prisma, PricingRegion } from "@/generated/control-client";
import { controlDb } from "@/lib/control-prisma";
import { AppError } from "@/middlewares/error-handler";

type ControlDbOrTx = typeof controlDb | Prisma.TransactionClient;

// A country's region is the one listing it; anything unlisted gets the
// default region. Prices are hand-set per region (purchasing power), never
// converted from INR — see the PricingRegion model.
async function resolveRegion(countryCode: string | null | undefined, db: ControlDbOrTx = controlDb): Promise<PricingRegion> {
  const code = countryCode?.trim().toUpperCase();
  const region =
    (code && (await db.pricingRegion.findFirst({ where: { countryCodes: { has: code } } }))) ||
    (await db.pricingRegion.findFirst({ where: { isDefault: true } }));
  if (!region) {
    throw new AppError("No pricing region is configured", 500);
  }
  return region;
}

async function regionForOrganization(organizationId: string): Promise<PricingRegion> {
  const organization = await controlDb.organization.findUnique({
    where: { id: organizationId },
    select: { countryCode: true, pricingRegion: true },
  });
  if (!organization) throw new AppError("Organization not found", 404);
  return organization.pricingRegion ?? resolveRegion(organization.countryCode);
}

// The price book for one region: every sellable plan (with its price, or
// 0 for the free plan) and every active add-on that has a price there.
async function catalog(region: PricingRegion) {
  const [plans, addons] = await Promise.all([
    controlDb.plan.findMany({
      where: { isActive: true, code: { not: null } },
      include: { prices: { where: { regionId: region.id, isActive: true } } },
      orderBy: { priceMonthly: "asc" },
    }),
    controlDb.addon.findMany({
      where: { isActive: true },
      include: { prices: { where: { regionId: region.id, isActive: true } } },
      orderBy: { code: "asc" },
    }),
  ]);

  return {
    region: { code: region.code, name: region.name, currency: region.currency },
    plans: plans
      .filter((p) => p.code === "free" || p.prices.length > 0)
      .map((p) => ({
        code: p.code,
        name: p.name,
        features: p.features,
        storageLimitBytes: p.storageLimitBytes?.toString() ?? null,
        whatsappMessagesPerMonth: p.whatsappMessagesPerMonth,
        smsMessagesPerMonth: p.smsMessagesPerMonth,
        trialDays: p.trialDays,
        prices: p.prices.map((price) => ({ interval: price.interval, amount: price.amount.toString() })),
      })),
    addons: addons
      .filter((a) => a.prices.length > 0)
      .map((a) => ({
        code: a.code,
        name: a.name,
        kind: a.kind,
        billing: a.billing,
        unitAmount: a.unitAmount.toString(),
        validityDays: a.validityDays,
        price: a.prices[0].amount.toString(),
      })),
  };
}

async function publicCatalog(countryCode?: string) {
  return catalog(await resolveRegion(countryCode));
}

async function catalogForOrganization(organizationId: string) {
  return catalog(await regionForOrganization(organizationId));
}

export const pricingService = { resolveRegion, regionForOrganization, publicCatalog, catalogForOrganization };
