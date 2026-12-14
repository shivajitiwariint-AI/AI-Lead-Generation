/**
 * Medhavya pilot configuration setup (Master Phase 8).
 *
 * Writes CompanyProfile.targetMarket.pilot for a tenant:
 *   { enabled: true, dryRun: true, categories: [...],
 *     dailyTargets: { prospects: 30, qualified: 15, drafts: 10, communications: 10 } }
 * Existing targetMarket keys are preserved. Pilot behaviour additionally
 * requires the platform env PILOT_ENABLED=true on the app instance.
 *
 * SAFE BY DEFAULT: without `--execute` this prints the config and touches
 * no database.
 *
 * Usage:
 *   node scripts/setup-medhavya-pilot.js                 (dry run)
 *   node scripts/setup-medhavya-pilot.js --execute --tenant-slug=medhavya
 */

const PILOT = {
  enabled: true,
  dryRun: true,
  categories: [
    "Business website development",
    "Real Estate CRM",
    "Document AI",
    "IT outsourcing",
    "AI automation",
  ],
  dailyTargets: { prospects: 30, qualified: 15, drafts: 10, communications: 10 },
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
    console.log("[dry-run] Pilot config that would be written to targetMarket.pilot:");
    console.log(JSON.stringify(PILOT, null, 2));
    console.log("[dry-run] No database was contacted. Re-run with --execute --tenant-slug=<slug> to apply.");
    console.log("[dry-run] Remember: pilot behaviour also requires PILOT_ENABLED=true on the app instance.");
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
    if (tenant.slug === "platform") throw new Error("Refusing to write pilot config into the platform tenant.");

    const profile = await prisma.companyProfile.findUnique({ where: { tenantId: tenant.id } });
    const targetMarket = profile?.targetMarket && typeof profile.targetMarket === "object" ? profile.targetMarket : {};
    const merged = { ...targetMarket, pilot: PILOT };

    await prisma.companyProfile.upsert({
      where: { tenantId: tenant.id },
      create: { tenantId: tenant.id, targetMarket: merged },
      update: { targetMarket: merged },
    });

    console.log(`[execute] tenant=${tenant.slug}: pilot config written (dryRun=${PILOT.dryRun}, targets=${JSON.stringify(PILOT.dailyTargets)})`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("[setup-medhavya-pilot] FAILED:", err.message);
  process.exit(1);
});
