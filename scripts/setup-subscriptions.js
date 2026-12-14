/**
 * Subscription backfill (Subscription S3).
 *
 * Every tenant without a Subscription row receives one:
 * - tenant.planId set  → subscription on that plan (ACTIVE; perpetual for
 *   free plans, +1 month for paid plans so expiry is explicit, not silent)
 * - tenant.planId null → Free plan perpetual subscription
 * Existing subscriptions are never modified. SAFE BY DEFAULT (dry run).
 *
 * Usage:
 *   node scripts/setup-subscriptions.js                 (dry run)
 *   node scripts/setup-subscriptions.js --execute
 */

function perpetualEnd() {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 100);
  return d;
}

function monthEnd() {
  const d = new Date();
  d.setMonth(d.getMonth() + 1);
  return d;
}

async function main() {
  const execute = process.argv.includes("--execute");
  const { PrismaClient } = require("@prisma/client");
  const prisma = new PrismaClient();
  try {
    const freePlan = await prisma.plan.findUnique({ where: { slug: "free" } });
    if (!freePlan) throw new Error("Free plan (slug: free) not found — run setup-plans.js --execute first.");

    const tenants = await prisma.tenant.findMany({
      where: { slug: { not: "platform" } },
      select: { id: true, slug: true, planId: true },
    });

    let created = 0;
    for (const tenant of tenants) {
      const existing = await prisma.subscription.findFirst({
        where: { tenantId: tenant.id },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });
      if (existing) {
        console.log(`[skip] ${tenant.slug}: subscription exists`);
        continue;
      }
      const planId = tenant.planId ?? freePlan.id;
      const plan = planId === freePlan.id ? freePlan : await prisma.plan.findUnique({ where: { id: planId } });
      const isFree = !plan || plan.slug === "free" || plan.priceMonthly === 0;
      const periodEnd = isFree ? perpetualEnd() : monthEnd();
      const cycle = isFree ? "none" : "monthly";
      console.log(
        `[${execute ? "execute" : "dry-run"}] ${tenant.slug}: create ${isFree ? "Free perpetual" : "paid"} subscription (plan=${plan?.slug ?? planId})`
      );
      if (execute) {
        await prisma.subscription.create({
          data: {
            tenantId: tenant.id,
            planId,
            status: "ACTIVE",
            currentPeriodStart: new Date(),
            currentPeriodEnd: periodEnd,
            billingCycle: cycle,
          },
        });
        if (!tenant.planId) {
          await prisma.tenant.update({ where: { id: tenant.id }, data: { planId } });
        }
        created++;
      }
    }
    console.log(execute ? `[execute] created ${created} subscription(s).` : "[dry-run] No changes made.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("[setup-subscriptions] FAILED:", err.message);
  process.exit(1);
});
