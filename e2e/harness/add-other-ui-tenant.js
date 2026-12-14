// Adds a second fictional tenant to the isolated UI DB for cross-tenant checks.
const fs = require("fs");
const path = require("path");
const { PrismaClient } = require("@prisma/client");

const env = fs.readFileSync(path.join(process.cwd(), ".env"), "utf8");
const base = env.split(/\r?\n/).find((line) => line.startsWith("DATABASE_URL="))?.slice("DATABASE_URL=".length).trim().replace(/^"|"$/g, "");
if (!base) throw new Error("DATABASE_URL missing");
const scratch = base.replace(/\/ai_lead_gen(\?|$)/, "/ai_lead_gen_ui_test$1");
const p = new PrismaClient({ datasources: { db: { url: scratch } } });

(async () => {
  const tenant = await p.tenant.upsert({
    where: { slug: "other-ui-test" },
    update: {},
    create: { name: "Other UI Test", slug: "other-ui-test", status: "ACTIVE", enabledModules: ["leads", "company", "icps", "research"] },
  });
  const existing = await p.idealCustomerProfile.findFirst({ where: { tenantId: tenant.id, name: "Other Tenant Secret ICP" } });
  const icp =
    existing ??
    (await p.idealCustomerProfile.create({
      data: {
        tenantId: tenant.id,
        name: "Other Tenant Secret ICP",
        targetIndustries: ["financeinsurance"],
        locations: [{ city: "Mumbai" }],
        positiveKeywords: ["audit"],
        scoreThreshold: 70,
        status: "approved",
        version: 1,
      },
    }));
  console.log(JSON.stringify({ tenant: tenant.slug, icpId: icp.id }));
  await p.$disconnect();
})().catch(async (error) => {
  console.error(error.message);
  await p.$disconnect();
  process.exit(1);
});
