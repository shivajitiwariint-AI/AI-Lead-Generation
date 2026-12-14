// Isolated-TiDB integration tests for the concurrency fixes.
// Run: npx vitest run --config vitest.integration.config.ts
//
// Creates a scratch database, applies every migration, seeds fictional
// tenants, exercises the REAL application functions concurrently, then drops
// the database. No paid provider is called.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";

const suffix = Date.now().toString(36);
const scratchName = `ai_lead_gen_it_${suffix}`;
let scratchUrl = "";
let db: any; // Prisma client pointed at the scratch database
let reserveAiRequest: typeof import("@/lib/ai-gateway").reserveAiRequest;
let withTenantCapacityLock: typeof import("@/lib/plan-limits").withTenantCapacityLock;
let assertPlanCapacity: typeof import("@/lib/plan-limits").assertPlanCapacity;

const tenants: Record<string, string> = {};

beforeAll(async () => {
  // Load local .env when the runner did not provide the environment.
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
  if (scratchUrl === base) throw new Error("Could not derive the scratch database URL");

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
  if (migrated.status !== 0) {
    throw new Error(`Migration failed: ${String(migrated.stderr).slice(-800)}`);
  }

  db = new PrismaClient({ datasources: { db: { url: scratchUrl } } });

  const now = new Date();
  const end = new Date(Date.now() + 30 * 86400000);
  const makePlan = (name: string, limits: Record<string, unknown>) =>
    db.plan.create({
      data: { name, slug: `${name.toLowerCase().replace(/\s+/g, "-")}-${suffix}`, limits, features: [] },
    });
  const makeTenant = async (label: string, planId: string) => {
    const tenant = await db.tenant.create({
      data: { name: `IT ${label}`, slug: `it-${label}-${suffix}`, status: "ACTIVE", planId },
    });
    await db.subscription.create({
      data: {
        tenantId: tenant.id,
        planId,
        status: "ACTIVE",
        currentPeriodStart: now,
        currentPeriodEnd: end,
        billingCycle: "monthly",
      },
    });
    tenants[label] = tenant.id;
    return tenant.id;
  };

  const quotaPlan = await makePlan("IT Quota", { aiRequestsMonthly: 1, aiTokensMonthly: 100 });
  const tokenPlan = await makePlan("IT Tokens", { aiRequestsMonthly: 100, aiTokensMonthly: 100 });
  const capacityPlan = await makePlan("IT Capacity", { maxLeads: 1 });
  const roomyPlan = await makePlan("IT Roomy", { maxLeads: 5, aiRequestsMonthly: 1 });

  await makeTenant("quota", quotaPlan.id);
  await makeTenant("tokens", tokenPlan.id);
  await makeTenant("capacity", capacityPlan.id);
  await makeTenant("roomy", roomyPlan.id);
  await makeTenant("isolation", quotaPlan.id);

  // Point the application's Prisma singleton at the scratch database BEFORE
  // loading application services. A larger pool keeps ten concurrent
  // integration transactions from exhausting connections.
  process.env.DATABASE_URL =
    scratchUrl + (scratchUrl.includes("?") ? "&" : "?") + "connection_limit=15&pool_timeout=30";
  ({ reserveAiRequest } = await import("@/lib/ai-gateway"));
  ({ withTenantCapacityLock, assertPlanCapacity } = await import("@/lib/plan-limits"));
});

afterAll(async () => {
  if (db) await db.$disconnect();
  const { PrismaClient } = await import("@prisma/client");
  const cleanup = new PrismaClient();
  await cleanup.$executeRawUnsafe(`DROP DATABASE IF EXISTS \`${scratchName}\``);
  await cleanup.$disconnect();
});

async function clearReservations() {
  await db.aIUsageLog.deleteMany({ where: { tenantId: { in: Object.values(tenants) } } });
}

describe("AI quota reservations on TiDB", () => {
  it("reserves exactly one of ten concurrent requests when one remains", async () => {
    await clearReservations();
    const outcomes = await Promise.allSettled(
      Array.from({ length: 10 }, () =>
        reserveAiRequest({ tenantId: tenants.quota, prompt: "hello", maxTokens: 5 })
      )
    );
    const fulfilled = outcomes.filter((o) => o.status === "fulfilled");
    const rejected = outcomes.filter(
      (o): o is PromiseRejectedResult => o.status === "rejected"
    );
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(9);
    for (const rejection of rejected) {
      expect(String((rejection.reason as any)?.code)).toBe("AI_QUOTA_EXCEEDED");
    }
    expect(await db.aIUsageLog.count({ where: { tenantId: tenants.quota } })).toBe(1);
  });

  it("never lets concurrent token reservations exceed the token quota", async () => {
    await clearReservations();
    // 100 token quota, each reservation reserves prompt + 30 output tokens.
    const outcomes = await Promise.allSettled(
      Array.from({ length: 10 }, () =>
        reserveAiRequest({ tenantId: tenants.tokens, prompt: "hello", maxTokens: 30 })
      )
    );
    const rows = await db.aIUsageLog.findMany({ where: { tenantId: tenants.tokens } });
    const reserved = rows.reduce(
      (sum: number, row: any) => sum + row.inputTokens + row.outputTokens,
      0
    );
    expect(outcomes.filter((o) => o.status === "fulfilled").length).toBeGreaterThan(0);
    expect(reserved).toBeLessThanOrEqual(100);
    // Every rejected request is an honest quota error, never a provider call.
    for (const outcome of outcomes) {
      if (outcome.status === "rejected") {
        expect(String((outcome.reason as any)?.code)).toBe("AI_QUOTA_EXCEEDED");
      }
    }
  });

  it("keeps tenants independent", async () => {
    await clearReservations();
    // quota tenant uses its only request
    await reserveAiRequest({ tenantId: tenants.quota, prompt: "hello", maxTokens: 5 });
    await expect(
      reserveAiRequest({ tenantId: tenants.quota, prompt: "hello", maxTokens: 5 })
    ).rejects.toMatchObject({ code: "AI_QUOTA_EXCEEDED" });
    // isolation tenant has the same plan but its own quota
    await expect(
      reserveAiRequest({ tenantId: tenants.isolation, prompt: "hello", maxTokens: 5 })
    ).resolves.toEqual(expect.any(String));
  });
});

describe("subscription capacity locks on TiDB", () => {
  it("creates exactly one of ten concurrent leads when one slot remains", async () => {
    const outcomes = await Promise.allSettled(
      Array.from({ length: 10 }, (_, i) =>
        withTenantCapacityLock(tenants.capacity, async (tx) => {
          await assertPlanCapacity(tx, tenants.capacity, "maxLeads");
          return tx.lead.create({
            data: { tenantId: tenants.capacity, name: `IT concurrent lead ${i}` },
          });
        })
      )
    );
    expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    expect(
      await db.lead.count({ where: { tenantId: tenants.capacity } })
    ).toBe(1);
  });

  it("releases the lock when a locked transaction fails", async () => {
    await expect(
      withTenantCapacityLock(tenants.roomy, async () => {
        throw new Error("intentional failure");
      })
    ).rejects.toThrow("intentional failure");

    const lead = await withTenantCapacityLock(tenants.roomy, async (tx) =>
      tx.lead.create({ data: { tenantId: tenants.roomy, name: "IT after failure" } })
    );
    expect(lead.id).toEqual(expect.any(String));
  });
});
