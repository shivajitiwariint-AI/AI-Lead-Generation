/**
 * Medhavya draft ICP profiles (owner approval required before they are used).
 *
 *   node scripts/setup-medhavya-icps.js            # dry run (default)
 *   node scripts/setup-medhavya-icps.js --execute  # write drafts
 *
 * Requires the ICP migration (20261214220000_icp_profiles) to be applied for
 * --execute. Profiles are created as drafts and are never activated here.
 * Product names are validated against Medhavya's existing catalogue.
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

const LOCATIONS = ["Noida", "Greater Noida", "Ghaziabad", "Delhi", "Gurugram"].map((city) => ({
  city,
  country: "India",
}));

const PROFILES = [
  {
    name: "ERP Development",
    description: "Manufacturers, distributors and wholesalers that need ERP-style business management software.",
    targetIndustries: ["manufacturingb2b", "retailwholesale"],
    problems: ["manual stock and order tracking", "disconnected sales and purchase records"],
    products: ["Custom CRM and ERP"],
    positiveKeywords: ["ERP", "inventory software", "business management software"],
    negativeKeywords: ["job vacancy", "internship", "training course"],
  },
  {
    name: "Inventory Management",
    description: "Warehouses, retail, wholesale and manufacturing businesses with stock accuracy problems.",
    targetIndustries: ["manufacturingb2b", "retailwholesale"],
    problems: ["stock mismatch", "manual inventory registers"],
    products: ["Custom CRM and ERP", "Business Automation"],
    positiveKeywords: ["inventory management", "stock software", "warehouse system"],
    negativeKeywords: ["job vacancy", "free download"],
  },
  {
    name: "CRM Development",
    description: "Professional services, B2B businesses, education organizations and SMEs needing customer management.",
    targetIndustries: ["professionalservices", "education", "softwareit"],
    problems: ["leads lost in spreadsheets", "no follow-up tracking"],
    products: ["Custom CRM and ERP", "AI Lead Generation"],
    positiveKeywords: ["CRM", "customer management software", "sales tracking"],
    negativeKeywords: ["job vacancy", "internship"],
  },
  {
    name: "Document AI",
    description: "Accounting firms, logistics companies and document-intensive organizations.",
    targetIndustries: ["financeinsurance", "manufacturingb2b", "professionalservices"],
    problems: ["manual invoice data entry", "PDF processing overhead"],
    products: ["Document AI Enterprise"],
    positiveKeywords: ["invoice automation", "document extraction", "OCR workflow"],
    negativeKeywords: ["job vacancy", "scanner repair"],
  },
  {
    name: "AI Workflow Automation",
    description: "SMEs and enterprises with documented automation requirements.",
    targetIndustries: ["manufacturingb2b", "retailwholesale", "professionalservices", "healthcare"],
    problems: ["repetitive manual operations", "customer support backlog"],
    products: ["Business Automation", "Generative AI Solutions", "Agentic AI"],
    positiveKeywords: ["workflow automation", "AI automation", "process automation"],
    negativeKeywords: ["job vacancy", "tutorial"],
  },
  {
    name: "Custom Software and IT Outsourcing",
    description: "Organizations with published software development requirements, including eligible Software & IT companies.",
    targetIndustries: ["manufacturingb2b", "retailwholesale", "education", "healthcare", "softwareit"],
    problems: ["no in-house development capacity", "legacy application maintenance"],
    products: ["IT Outsourcing", "Business Website Development", "Technical Consulting"],
    positiveKeywords: ["software development requirement", "IT outsourcing", "custom application"],
    negativeKeywords: ["job vacancy", "internship"],
  },
];

(async () => {
  loadEnvFile(path.join(__dirname, "..", ".env"));
  const execute = process.argv.includes("--execute");
  const { PrismaClient } = require("@prisma/client");
  const prisma = new PrismaClient();

  const tenant = await prisma.tenant.findUnique({ where: { slug: "https-medhavya-com" }, select: { id: true, name: true } });
  if (!tenant) throw new Error("Medhavya tenant not found");
  const profile = await prisma.companyProfile.findUnique({ where: { tenantId: tenant.id }, select: { industry: true, products: true, services: true } });
  const catalogue = [
    ...(Array.isArray(profile?.products) ? profile.products.map((p) => String(p?.name ?? "")) : []),
    ...(Array.isArray(profile?.services) ? profile.services.map((p) => String(p?.name ?? "")) : []),
  ].filter(Boolean);

  const problems = [];
  for (const icp of PROFILES) {
    for (const product of icp.products) {
      if (!catalogue.includes(product)) problems.push(`${icp.name}: unknown product "${product}"`);
    }
  }
  if (problems.length) {
    console.error("Catalogue mismatch:\n  " + problems.join("\n  "));
    process.exit(1);
  }

  console.log(`Medhavya: ${tenant.name} · industry snapshot ${profile?.industry ?? "none"}`);
  console.log(`${execute ? "WRITING" : "DRY RUN - no changes"}: ${PROFILES.length} draft ICP profiles`);
  for (const icp of PROFILES) {
    console.log(`- ${icp.name} · targets ${icp.targetIndustries.join(", ")} · products ${icp.products.join(", ")}`);
    if (!execute) continue;
    await prisma.$transaction(async (tx) => {
      const existing = await tx.idealCustomerProfile.findFirst({ where: { tenantId: tenant.id, name: icp.name }, select: { id: true } });
      if (existing) {
        console.log(`  (kept existing ${icp.name})`);
        return;
      }
      const row = await tx.idealCustomerProfile.create({
        data: {
          tenantId: tenant.id,
          name: icp.name,
          description: icp.description,
          sellerIndustry: profile?.industry ?? null,
          targetIndustries: icp.targetIndustries,
          locations: LOCATIONS,
          problems: icp.problems,
          positiveKeywords: icp.positiveKeywords,
          negativeKeywords: icp.negativeKeywords,
          status: "draft",
          version: 1,
        },
      });
      await tx.iCPProduct.createMany({
        data: icp.products.map((productName) => ({ tenantId: tenant.id, icpId: row.id, productName })),
      });
    });
  }
  console.log(execute ? "Drafts written - owner approval is still required before use." : "Run with --execute after the ICP migration is approved and applied.");
  await prisma.$disconnect();
})().catch((err) => { console.error("ICP SETUP FAILED:", err.message); process.exit(1); });
