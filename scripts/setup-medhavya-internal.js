/**
 * Internal Enterprise subscription for the Medhavya tenant (Subscription S5/Task 9).
 *
 * Assigns the Enterprise plan (custom pricing, ₹0 charge by assignment —
 * no payment record) with generous configurable limits and
 * entitlementsOverride { internal: true } (renewal-exempt). This is tenant
 * DATA, not a code bypass: security, tenant isolation, suppression checks,
 * and human approval gates are unchanged.
 *
 * SAFE BY DEFAULT: dry run unless --execute with an explicit tenant.
 *
 * Usage:
 *   node scripts/setup-medhavya-internal.js                 (dry run)
 *   node scripts/setup-medhavya-internal.js --execute --tenant-slug=https-medhavya-com
 */

const INTERNAL_LIMITS = {
  maxLeads: -1,
  maxUsers: -1,
  maxCampaigns: -1,
  maxDocuments: -1,
  maxWorkspaces: -1,
};

function parseArgs(argv) {
  const args = { execute: false, tenantSlug: null, tenantId: null };
  for (const a of argv) {
    if (a === "--execute") args.execute = true;
    else if (a.startsWith("--tenant-slug=")) args.tenantSlug = a.slice("--tenant-slug=".length);
    else if (a.startsWith("--tenant-id=")) args.tenantId = a.slice("--tenant-id=".length);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (!args.execute) {
    console.log("[dry-run] Would ensure Enterprise plan (unlimited limits, internal) and assign it to the tenant with");
    console.log("[dry-run] subscription ACTIVE, billingCycle=none, periodEnd=+100y, entitlementsOverride={internal:true}.");
    console.log("[dry-run] No database was contacted. Re-run with --execute --tenant-slug=<slug> to apply.");
    return;
  }

  if (!args.tenantSlug && !args.tenantId) {
    throw new Error("Refusing to guess the tenant: pass --tenant-slug=<slug> or --tenant-id=<id> with --execute.");
  }

  const { PrismaClient } = require("@prisma/client");
  const prisma = new PrismaClient();
  try {
    const tenant = args.tenantId
      ? await prisma.tenant.findUnique({ where: { id: args.tenantId } })
      : await prisma.tenant.findUnique({ where: { slug: args.tenantSlug } });
    if (!tenant) throw new Error("Tenant not found for the given slug/id.");
    if (tenant.slug === "platform") throw new Error("Refusing to assign internal Enterprise to the platform tenant.");

    let plan = await prisma.plan.findUnique({ where: { slug: "enterprise" } });
    if (!plan) {
      plan = await prisma.plan.create({
        data: {
          name: "Enterprise",
          slug: "enterprise",
          description: "For larger teams and agencies.",
          priceMonthly: null,
          priceAnnual: null,
          currency: "INR",
          supportLevel: "Internal",
          ctaLabel: "Create a workspace",
          active: true,
          featured: false,
          sortOrder: 3,
          limits: INTERNAL_LIMITS,
          features: ["Unlimited leads", "Dedicated AI agents", "Custom integrations", "Priority support", "Internal — Medhavya"],
        },
      });
      console.log("[execute] created Enterprise plan");
    } else {
      const features = Array.isArray(plan.features) ? plan.features : [];
      await prisma.plan.update({
        where: { id: plan.id },
        data: {
          limits: INTERNAL_LIMITS,
          supportLevel: "Internal",
          features: features.includes("Internal — Medhavya") ? features : [...features, "Internal — Medhavya"],
        },
      });
      console.log("[execute] updated Enterprise plan to internal limits");
    }

    const now = new Date();
    const periodEnd = new Date(now);
    periodEnd.setFullYear(periodEnd.getFullYear() + 100);

    await prisma.tenant.update({ where: { id: tenant.id }, data: { planId: plan.id } });

    const existing = await prisma.subscription.findFirst({
      where: { tenantId: tenant.id },
      orderBy: { createdAt: "desc" },
    });
    const subscription = existing
      ? await prisma.subscription.update({
          where: { id: existing.id },
          data: {
            planId: plan.id,
            status: "ACTIVE",
            billingCycle: "none",
            currentPeriodStart: now,
            currentPeriodEnd: periodEnd,
            cancelAtPeriodEnd: false,
            entitlementsOverride: { internal: true },
          },
        })
      : await prisma.subscription.create({
          data: {
            tenantId: tenant.id,
            planId: plan.id,
            status: "ACTIVE",
            billingCycle: "none",
            currentPeriodStart: now,
            currentPeriodEnd: periodEnd,
            cancelAtPeriodEnd: false,
            entitlementsOverride: { internal: true },
          },
        });

    await prisma.auditLog.create({
      data: {
        tenantId: tenant.id,
        actorId: null,
        actorType: "system",
        action: "subscription.assign",
        category: "billing",
        targetType: "subscription",
        targetId: subscription.id,
        metadata: { planId: plan.id, planSlug: "enterprise", internal: true, script: "setup-medhavya-internal" },
      },
    });

    console.log(`[execute] tenant=${tenant.slug}: internal Enterprise assigned (subscription ${subscription.id}).`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("[setup-medhavya-internal] FAILED:", err.message);
  process.exit(1);
});
