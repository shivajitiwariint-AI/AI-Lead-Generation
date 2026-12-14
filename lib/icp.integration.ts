// ICP workflow integration test on an isolated TiDB database.
// Run: npx vitest run --config vitest.integration.config.ts
// Creates a scratch database, applies all migrations, seeds one fictional
// tenant and exercises the real ICP store functions.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";

const suffix = Date.now().toString(36);
const scratchName = `ai_lead_gen_icp_${suffix}`;
let scratchUrl = "";
let db: any;
let store: typeof import("@/lib/icp-store");
let tenantId = "";
let otherTenantId = "";

beforeAll(async () => {
  if (fs.existsSync(".env")) {
    for (const line of fs.readFileSync(".env", "utf8").split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
      if (match && process.env[match[1]] === undefined) {
        process.env[match[1]] = match[2].replace(/^"|"$/g, "");
      }
    }
  }
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error("DATABASE_URL is required");
  scratchUrl = base.replace(/\/ai_lead_gen(\?|$)/, `/${scratchName}$1`);
  if (scratchUrl === base) throw new Error("Could not derive a scratch database URL");

  const { PrismaClient } = await import("@prisma/client");
  const admin = new PrismaClient();
  await admin.$executeRawUnsafe(`CREATE DATABASE \`${scratchName}\``);
  await admin.$disconnect();

  const { spawnSync } = await import("node:child_process");
  const migrated = spawnSync("npx", ["prisma", "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL: scratchUrl },
    encoding: "utf8",
    shell: true,
    timeout: 600_000,
  });
  if (migrated.status !== 0) throw new Error(`Migration failed: ${String(migrated.stderr).slice(-600)}`);

  db = new PrismaClient({ datasources: { db: { url: scratchUrl } } });

  const tenant = await db.tenant.create({
    data: { name: "ICP Integration Co", slug: `icp-it-${suffix}`, status: "ACTIVE" },
  });
  tenantId = tenant.id;
  const other = await db.tenant.create({
    data: { name: "Other Tenant", slug: `icp-other-${suffix}`, status: "ACTIVE" },
  });
  otherTenantId = other.id;

  await db.companyProfile.create({
    data: {
      tenantId,
      industry: "softwareit",
      products: [{ name: "ERP Suite" }, { name: "CRM Suite" }],
      services: [{ name: "Consulting" }],
    },
  });
  await db.companyProfile.create({
    data: { tenantId: otherTenantId, industry: "realestate", products: [{ name: "ERP Suite" }] },
  });

  process.env.DATABASE_URL =
    scratchUrl + (scratchUrl.includes("?") ? "&" : "?") + "connection_limit=10&pool_timeout=30";
  store = await import("@/lib/icp-store");
});

afterAll(async () => {
  if (db) await db.$disconnect();
  const { PrismaClient } = await import("@prisma/client");
  const cleanup = new PrismaClient();
  await cleanup.$executeRawUnsafe(`DROP DATABASE IF EXISTS \`${scratchName}\``);
  await cleanup.$disconnect();
});

describe("ICP workflow on TiDB", () => {
  it("creates a profile with multiple product associations and reads it back", async () => {
    const created = await store.createIcp({
      tenantId,
      actorId: "user-1",
      sellerIndustry: "softwareit",
      input: {
        name: "ERP buyers",
        targetIndustries: ["manufacturingb2b", "retailwholesale"],
        products: ["ERP Suite", "CRM Suite"],
        positiveKeywords: ["ERP"],
        locations: [{ city: "Noida" }],
      },
    });
    expect(created.status).toBe("draft");
    expect(created.version).toBe(1);
    expect((created.products ?? []).sort()).toEqual(["CRM Suite", "ERP Suite"]);
    expect(created.targetIndustries).toContain("manufacturingb2b");

    const loaded = await store.getIcp(tenantId, created.id);
    expect((loaded?.products ?? []).sort()).toEqual(["CRM Suite", "ERP Suite"]);
  });

  it("rejects product associations outside the tenant catalogue", async () => {
    await expect(
      store.createIcp({
        tenantId,
        actorId: "user-1",
        sellerIndustry: "softwareit",
        input: { name: "Bad products", targetIndustries: ["education"], products: ["Ghost Software"] },
      })
    ).rejects.toThrow(/Unknown catalogue product/);
  });

  it("bumps the version and requires re-approval after an edit", async () => {
    const created = await store.createIcp({
      tenantId,
      actorId: "user-1",
      sellerIndustry: "softwareit",
      input: { name: "Versioned", targetIndustries: ["education"], products: ["ERP Suite"] },
    });
    const approved = await store.updateIcp({
      tenantId,
      actorId: "owner-1",
      id: created.id,
      sellerIndustry: "softwareit",
      canApprove: true,
      input: { name: "Versioned", targetIndustries: ["education"], products: ["ERP Suite"], status: "approved" },
    });
    expect(approved?.status).toBe("approved");
    expect(approved?.version).toBe(1);

    const edited = await store.updateIcp({
      tenantId,
      actorId: "owner-1",
      id: created.id,
      sellerIndustry: "softwareit",
      canApprove: true,
      input: { name: "Versioned", targetIndustries: ["education", "healthcare"], products: ["ERP Suite"] },
    });
    expect(edited?.status).toBe("draft");
    expect(edited?.version).toBe(2);
    expect(edited?.approvedAt).toBeNull();
  });

  it("only allows a Company Owner to approve", async () => {
    const created = await store.createIcp({
      tenantId,
      actorId: "user-1",
      sellerIndustry: "softwareit",
      input: { name: "Approval gate", targetIndustries: ["healthcare"], products: ["ERP Suite"] },
    });
    await expect(
      store.updateIcp({
        tenantId,
        actorId: "user-1",
        id: created.id,
        sellerIndustry: "softwareit",
        canApprove: false,
        input: { name: "Approval gate", targetIndustries: ["healthcare"], products: ["ERP Suite"], status: "approved" },
      })
    ).rejects.toThrow(/Company Owner/);
  });

  it("clones and archives without deleting the source", async () => {
    const created = await store.createIcp({
      tenantId,
      actorId: "user-1",
      sellerIndustry: "softwareit",
      input: { name: "Clone source", targetIndustries: ["retailwholesale"], products: ["CRM Suite"] },
    });
    const clone = await store.cloneIcp({ tenantId, actorId: "user-1", id: created.id });
    expect(clone?.id).not.toBe(created.id);
    expect(clone?.status).toBe("draft");
    expect(clone?.products).toEqual(["CRM Suite"]);

    expect(await store.archiveIcp(tenantId, created.id)).toBe(true);
    expect((await store.getIcp(tenantId, created.id))?.status).toBe("archived");
  });

  it("enforces unique profile names per tenant", async () => {
    await store.createIcp({
      tenantId,
      actorId: "user-1",
      sellerIndustry: "softwareit",
      input: { name: "Unique name", targetIndustries: ["custom"], products: [] },
    });
    await expect(
      store.createIcp({
        tenantId,
        actorId: "user-1",
        sellerIndustry: "softwareit",
        input: { name: "Unique name", targetIndustries: ["custom"], products: [] },
      })
    ).rejects.toMatchObject({ code: "P2002" });
    // The same name is allowed for another tenant.
    const other = await store.createIcp({
      tenantId: otherTenantId,
      actorId: "user-2",
      sellerIndustry: "realestate",
      input: { name: "Unique name", targetIndustries: ["custom"], products: ["ERP Suite"] },
    });
    expect(other.tenantId).toBe(otherTenantId);
  });

  it("cannot read, edit or archive another tenant's ICP", async () => {
    const created = await store.createIcp({
      tenantId,
      actorId: "user-1",
      sellerIndustry: "softwareit",
      input: { name: "Private profile", targetIndustries: ["financeinsurance"], products: [] },
    });
    expect(await store.getIcp(otherTenantId, created.id)).toBeNull();
    expect(await store.archiveIcp(otherTenantId, created.id)).toBe(false);
    expect(
      await store.updateIcp({
        tenantId: otherTenantId,
        actorId: "user-2",
        id: created.id,
        sellerIndustry: "realestate",
        canApprove: true,
        input: { name: "Hijacked", targetIndustries: ["custom"] },
      })
    ).toBeNull();
    expect((await store.getIcp(tenantId, created.id))?.name).toBe("Private profile");
  });

  it("preserves existing catalogue and profile data", async () => {
    const profile = await db.companyProfile.findUnique({ where: { tenantId } });
    expect(profile.industry).toBe("softwareit");
    expect(profile.products).toEqual([{ name: "ERP Suite" }, { name: "CRM Suite" }]);
    expect(profile.services).toEqual([{ name: "Consulting" }]);
  });
});
