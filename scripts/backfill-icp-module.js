/**
 * Backfill the dedicated ICP module (Option 2) and optionally enable it.
 *
 *   node scripts/backfill-icp-module.js                      # dry run, all tenants
 *   node scripts/backfill-icp-module.js --execute            # write (owner approval)
 *   node scripts/backfill-icp-module.js --tenant https-medhavya-com --execute
 *
 * Preserves effective access for tenants that had ICP through `company`,
 * never removes modules, and is idempotent. No ICP profiles or products are
 * touched.
 */
const fs = require("fs");
const path = require("path");

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || process.env[m[1]] !== undefined) continue;
    process.env[m[1]] = m[2].replace(/^"|"$/g, "");
  }
}

function hadEffectiveIcpAccess(enabledModules) {
  if (!Array.isArray(enabledModules)) return true; // default set includes company
  return enabledModules.includes("company") || enabledModules.includes("icps") || enabledModules.includes("*");
}

function plan(tenants, onlySlug, backfilledTenantIds = new Set()) {
  const changes = [];
  for (const tenant of tenants) {
    if (onlySlug && tenant.slug !== onlySlug) continue;
    const list = Array.isArray(tenant.enabledModules) ? tenant.enabledModules.map(String) : null;
    if (!hadEffectiveIcpAccess(tenant.enabledModules)) continue;
    if (list !== null && list.includes("icps")) continue;
    // Already migrated once and since disabled on purpose -> leave it off.
    if (backfilledTenantIds.has(tenant.id)) continue;
    const before = list ?? [];
    const base = list ?? ["leads", "company", "pipeline", "emails", "activity"];
    changes.push({ tenant, before, after: Array.from(new Set([...base, "icps"])) });
    if (changes.length >= 100) break;
  }
  return changes;
}

(async () => {
  loadEnvFile(path.join(__dirname, "..", ".env"));
  const execute = process.argv.includes("--execute");
  const tenantIndex = process.argv.indexOf("--tenant");
  const onlySlug = tenantIndex >= 0 ? process.argv[tenantIndex + 1] : null;
  const { PrismaClient } = require("@prisma/client");
  const prisma = new PrismaClient();

  const tenants = await prisma.tenant.findMany({
    where: { slug: { not: "platform" } },
    select: { id: true, name: true, slug: true, enabledModules: true },
    orderBy: { name: "asc" },
  });
  const markers = await prisma.auditLog.findMany({
    where: { action: "icp.module_backfilled" },
    select: { tenantId: true },
    take: 1000,
  });
  const backfilledTenantIds = new Set(markers.map((row) => row.tenantId).filter(Boolean));
  const changes = plan(tenants, onlySlug, backfilledTenantIds);
  console.log(
    `${execute ? "WRITING" : "DRY RUN - no changes"}: ${changes.length} tenant(s) would get the ICP module${onlySlug ? ` (limited to ${onlySlug})` : ""}`
  );
  for (const change of changes) {
    console.log(`- ${change.tenant.slug}: ${JSON.stringify(change.before)} -> ${JSON.stringify(change.after)}`);
    if (!execute) continue;
    const result = await prisma.tenant.updateMany({
      where: { id: change.tenant.id, slug: change.tenant.slug },
      data: { enabledModules: change.after },
    });
    console.log(`  updated ${result.count} row(s)`);
    if (result.count > 0) {
      // Migration marker: a later run must not re-enable an explicit disable.
      await prisma.auditLog.create({
        data: {
          tenantId: change.tenant.id,
          actorType: "system",
          action: "icp.module_backfilled",
          category: "config",
          targetType: "tenant",
          targetId: change.tenant.id,
          metadata: { added: ["icps"], before: change.before },
        },
      });
    }
  }
  if (onlySlug && !tenants.some((tenant) => tenant.slug === onlySlug)) {
    throw new Error(`No workspace with slug "${onlySlug}"`);
  }
  if (!execute) console.log("Run with --execute after owner approval.");
  await prisma.$disconnect();
})().catch((err) => {
  console.error("ICP MODULE BACKFILL FAILED:", err.message);
  process.exit(1);
});
