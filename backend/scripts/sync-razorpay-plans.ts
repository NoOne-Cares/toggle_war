// Creates a Razorpay Plan for every active plan_prices / addon_prices row
// (recurring add-ons only) that doesn't have one yet, and stores its id.
// Run once after deploying the subscription migration, and again whenever a
// price row is added. Safe to re-run: synced rows are skipped.
//
// Razorpay plans are immutable — to change a price, add a NEW price row
// (deactivate the old one) and re-run; running subscriptions keep the old
// price until moved.
//
// Usage: npm run sync-razorpay-plans [-- --dry-run]

import { controlDb } from "@/lib/control-prisma";
import { razorpay, toMinorUnits } from "@/lib/razorpay";

const dryRun = process.argv.includes("--dry-run");

async function main() {
  if (!dryRun && !razorpay.isConfigured()) {
    console.error("RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are not set");
    process.exit(1);
  }

  const planPrices = await controlDb.planPrice.findMany({
    where: { razorpayPlanId: null, isActive: true, interval: "monthly" },
    include: { plan: true, region: true },
  });
  for (const price of planPrices) {
    const label = `${price.plan.name} — ${price.region.code} ${price.region.currency} ${price.amount}`;
    if (dryRun) {
      console.log(`[dry-run] would create plan: ${label}`);
      continue;
    }
    const created = await razorpay.createPlan({
      name: `${price.plan.name} (${price.region.code})`,
      amount: toMinorUnits(price.amount),
      currency: price.region.currency,
      notes: { planPriceId: price.id },
    });
    await controlDb.planPrice.update({ where: { id: price.id }, data: { razorpayPlanId: created.id } });
    console.log(`Created ${created.id}: ${label}`);
  }

  const addonPrices = await controlDb.addonPrice.findMany({
    where: { razorpayPlanId: null, isActive: true, addon: { billing: "recurring" } },
    include: { addon: true, region: true },
  });
  for (const price of addonPrices) {
    const label = `${price.addon.name} — ${price.region.code} ${price.region.currency} ${price.amount}`;
    if (dryRun) {
      console.log(`[dry-run] would create plan: ${label}`);
      continue;
    }
    const created = await razorpay.createPlan({
      name: `${price.addon.name} (${price.region.code})`,
      amount: toMinorUnits(price.amount),
      currency: price.region.currency,
      notes: { addonPriceId: price.id },
    });
    await controlDb.addonPrice.update({ where: { id: price.id }, data: { razorpayPlanId: created.id } });
    console.log(`Created ${created.id}: ${label}`);
  }

  console.log(`Done: ${planPrices.length} plan price(s), ${addonPrices.length} add-on price(s).`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => controlDb.$disconnect());
