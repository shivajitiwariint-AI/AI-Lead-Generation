/**
 * Plan catalogue sync (Subscription S2).
 *
 * Upserts the four published plans by slug with the advertised prices and
 * limits. SAFE BY DEFAULT: dry-run prints the catalogue, touches no DB.
 *
 * Usage:
 *   node scripts/setup-plans.js                 (dry run)
 *   node scripts/setup-plans.js --execute
 */

const PLANS = [
  {
    slug: "free",
    name: "Free",
    description: "Get started and explore.",
    priceMonthly: 0,
    priceAnnual: null,
    currency: "INR",
    supportLevel: "Community",
    ctaLabel: "Start free",
    active: true,
    featured: false,
    sortOrder: 0,
    limits: { maxLeads: 50, maxUsers: 2, maxCampaigns: 1, maxWorkspaces: 1 },
    features: [
      "Lead capture and scoring",
      "Website AI chatbot",
      "Manual email review",
      "One workspace",
    ],
  },
  {
    slug: "starter",
    name: "Starter",
    description: "For small teams.",
    priceMonthly: 1499,
    priceAnnual: null,
    currency: "INR",
    supportLevel: "Standard",
    ctaLabel: "Create a workspace",
    active: true,
    featured: false,
    sortOrder: 1,
    limits: { maxLeads: 500, maxUsers: 5, maxCampaigns: 3, maxWorkspaces: 3 },
    features: [
      "Up to 500 leads",
      "Automated outreach",
      "Human approval workflow",
      "Three workspaces",
    ],
  },
  {
    slug: "professional",
    name: "Professional",
    description: "For growing businesses.",
    priceMonthly: 4999,
    priceAnnual: null,
    currency: "INR",
    supportLevel: "Priority",
    ctaLabel: "Create a workspace",
    active: true,
    featured: true,
    sortOrder: 2,
    limits: { maxLeads: 1000, maxUsers: 25, maxCampaigns: 20 },
    features: [
      "Manage up to 1,000 leads per workspace",
      "Multi-channel outreach",
      "Advanced AI scoring",
      "Team and role management",
    ],
  },
  {
    slug: "enterprise",
    name: "Enterprise",
    description: "For larger teams and agencies.",
    priceMonthly: null,
    priceAnnual: null,
    currency: "INR",
    supportLevel: "Priority",
    ctaLabel: "Create a workspace",
    active: true,
    featured: false,
    sortOrder: 3,
    limits: { maxLeads: -1, maxUsers: -1, maxCampaigns: -1 },
    features: [
      "Unlimited leads",
      "Dedicated AI agents",
      "Custom integrations",
      "Priority support",
    ],
  },
];

async function main() {
  const execute = process.argv.includes("--execute");
  if (!execute) {
    console.log("[dry-run] Plan catalogue that would be upserted:");
    for (const p of PLANS) {
      console.log(`  - ${p.slug}: ₹${p.priceMonthly ?? "custom"}/mo limits=${JSON.stringify(p.limits)}`);
    }
    console.log("[dry-run] No database was contacted. Re-run with --execute to apply.");
    return;
  }

  const { PrismaClient } = require("@prisma/client");
  const prisma = new PrismaClient();
  try {
    for (const plan of PLANS) {
      const existing = await prisma.plan.findUnique({ where: { slug: plan.slug } });
      const data = { ...plan };
      if (existing) {
        await prisma.plan.update({ where: { id: existing.id }, data });
        console.log(`[execute] updated plan ${plan.slug}`);
      } else {
        await prisma.plan.create({ data });
        console.log(`[execute] created plan ${plan.slug}`);
      }
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("[setup-plans] FAILED:", err.message);
  process.exit(1);
});
