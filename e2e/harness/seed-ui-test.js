// Fictional seed for the isolated UI test database (never production).
const bcrypt = require("bcryptjs");
const { PrismaClient } = require("@prisma/client");

const base = process.env.DATABASE_URL;
const scratchUrl = base.replace(/\/ai_lead_gen(\?|$)/, "/ai_lead_gen_ui_test$1");
process.env.DATABASE_URL = scratchUrl;
const p = new PrismaClient({ datasources: { db: { url: scratchUrl } } });

(async () => {
  const tenant = await p.tenant.create({
    data: {
      name: "UI Test Co",
      slug: "ui-test-co",
      status: "ACTIVE",
      enabledModules: [
        "leads", "company", "icps", "campaigns", "research", "reports",
        "pipeline", "emails", "activity", "settings", "ai", "integrations", "team",
      ],
    },
  });
  const plan = await p.plan.create({
    data: { name: "UI Test Plan", slug: "ui-test-plan", limits: {}, features: [], priceMonthly: 0 },
  });
  await p.subscription.create({
    data: {
      tenantId: tenant.id,
      planId: plan.id,
      status: "ACTIVE",
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
      billingCycle: "monthly",
    },
  });

  const permissionKeys = [
    "settings:read", "settings:write", "leads:read", "leads:write", "campaigns:read",
    "campaigns:write", "integrations:read", "integrations:write", "ai:read", "ai:write",
    "reports:read", "users:read", "users:write", "roles:read", "roles:write",
    "messages:read", "messages:send", "messages:approve", "audit:read", "tenants:read",
    "tenants:write", "leads:delete", "leads:export",
  ];
  const permissions = [];
  for (const key of permissionKeys) {
    permissions.push(await p.permission.create({ data: { key, description: key } }));
  }
  const role = await p.role.create({
    data: { name: "Company Owner", type: "COMPANY_OWNER", description: "UI test owner" },
  });
  await p.rolePermission.createMany({
    data: permissions.map((permission) => ({ roleId: role.id, permissionId: permission.id })),
  });

  const password = await bcrypt.hash("Test123!pass", 10);
  const user = await p.user.create({
    data: {
      name: "UI Test Owner",
      email: "ui-owner@example.com",
      password,
      status: "ACTIVE",
      emailVerified: new Date(),
    },
  });
  await p.tenantUser.create({
    data: { tenantId: tenant.id, userId: user.id, roleId: role.id, status: "ACTIVE" },
  });
  await p.companyProfile.create({
    data: {
      tenantId: tenant.id,
      industry: "softwareit",
      website: "https://ui-test.example.com",
      description: "Fictional software company for UI testing.",
      products: [{ name: "ERP Suite" }, { name: "CRM Suite" }, { name: "Document AI" }],
      services: [{ name: "Consulting" }],
      onboardingCompleted: true,
    },
  });

  const icp = await p.idealCustomerProfile.create({
    data: {
      tenantId: tenant.id,
      name: "Manufacturing ERP Buyers",
      description: "Manufacturers needing ERP and inventory software.",
      sellerIndustry: "softwareit",
      targetIndustries: ["manufacturingb2b"],
      excludedIndustries: ["education"],
      locations: [{ city: "Noida" }],
      problems: ["manual stock tracking"],
      positiveKeywords: ["ERP"],
      negativeKeywords: ["job vacancy"],
      intentSignals: ["request for quotation"],
      scoreThreshold: 60,
      status: "approved",
      version: 1,
      approvedBy: user.id,
      approvedAt: new Date(),
    },
  });
  await p.iCPProduct.create({
    data: { tenantId: tenant.id, icpId: icp.id, productName: "ERP Suite" },
  });
  await p.idealCustomerProfile.create({
    data: {
      tenantId: tenant.id,
      name: "Document-Intensive Finance Teams",
      targetIndustries: ["financeinsurance"],
      status: "draft",
      version: 1,
    },
  });

  await p.lead.create({
    data: { tenantId: tenant.id, name: "Fictional Lead", company: "Fictional Manufacturing Ltd", status: "new" },
  });
  await p.campaign.create({
    data: { tenantId: tenant.id, name: "UI Test Campaign", status: "draft" },
  });

  console.log(JSON.stringify({
    tenant: tenant.slug,
    login: "ui-owner@example.com",
    icps: 2,
    approvedIcps: 1,
    products: 3,
    role: role.type,
  }));
  await p.$disconnect();
})().catch((err) => {
  console.error("SEED FAILED:", err.message.slice(0, 300));
  process.exit(1);
});
