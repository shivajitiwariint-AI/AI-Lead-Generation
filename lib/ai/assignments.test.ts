// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { DELETE, GET, PUT } from "@/app/api/v1/admin/ai/assignments/route";
import { POST as defaults } from "@/app/api/v1/admin/ai/assignments/defaults/route";
import { effectiveAssignment, MODULE_KEYS } from "./assignments";
import { listProviderKeyMatrix, resolveProviderCredential, saveProviderCredential } from "./credentials";
import { resolveModelForModule } from "@/lib/ai-gateway";

const db = vi.hoisted(() => ({
  tenant: { findFirst: vi.fn(), findMany: vi.fn() },
  aIModel: { findMany: vi.fn(), findUnique: vi.fn() },
  aIProvider: { findMany: vi.fn(), findUnique: vi.fn() },
  aITenantModel: { findFirst: vi.fn() },
  aIModuleAssignment: { findMany: vi.fn(), findFirst: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
  aICredential: { findUnique: vi.fn(), upsert: vi.fn(), findMany: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/auth-helpers", () => ({ requireSuperAdmin: async () => ({ userId: "admin" }) }));
vi.mock("@/lib/activity", () => ({}));
vi.mock("@/lib/ai/settings", () => ({ isModelEnabledForTenant: async () => true }));
vi.mock("@/lib/encryption", () => ({
  encryptSecret: (s: string) => "fixture:" + s,
  decryptSecret: (s: string) => s.slice(8),
  maskSecret: () => "masked",
}));

const scopes = ["platform", "one", "two"];
const providers = ["alpha", "beta"].map(id => ({ id, providerKey: id, enabled: true }));
const models = ["red", "blue", "green"].map((id, i) => ({
  id, modelKey: id, enabled: true, providerId: providers[i % 2].id,
}));
// Embedding-capable fixture: the Embeddings module accepts only this kind.
models.push({ id: "embed", modelKey: "nomic-embed-text", capabilities: ["embedding"], enabled: true, providerId: providers[0].id } as any);
const base = "http://localhost/api/v1/admin/ai/assignments";
const request = (body: unknown, method = "PUT") => new NextRequest(base, { method, body: JSON.stringify(body) });
const initial = scopes.flatMap(tenantId => MODULE_KEYS.map(moduleKey => ({
  tenantId, moduleKey,
  modelId: moduleKey === "embeddings" ? "embed" : "red",
  fallbackModelId: (moduleKey === "embeddings" ? null : "blue") as string | null,
})));
let rows: typeof initial;
beforeEach(() => {
  vi.resetAllMocks();
  rows = initial.map(r => ({ ...r }));
  db.tenant.findFirst.mockImplementation(({ where }) => scopes.includes(where.id) ? { id: where.id } : null);
  db.aIModel.findMany.mockImplementation(({ where }) => models.filter(m => where.id.in.includes(m.id)));
  db.aIModel.findUnique.mockImplementation(({ where }) => models.find(m => m.id === where.id));
  db.aIProvider.findMany.mockResolvedValue(providers);
  db.aIProvider.findUnique.mockImplementation(({ where }) => providers.find(p => p.id === where.id));
  db.aITenantModel.findFirst.mockResolvedValue(null);
  db.aIModuleAssignment.deleteMany.mockResolvedValue({ count: 1 });
  db.aIModuleAssignment.findMany.mockImplementation(async () => rows);
  db.aIModuleAssignment.findFirst.mockImplementation(({ where }) =>
    rows.find(r => r.tenantId === (where.tenantId ?? "platform") && r.moduleKey === where.moduleKey));
  db.aIModuleAssignment.upsert.mockImplementation(({ where, update, create }) => {
    const k = where.tenantId_moduleKey;
    const row = rows.find(r => r.tenantId === k.tenantId && r.moduleKey === k.moduleKey);
    if (row) return Object.assign(row, update);
    rows.push(create);
    return create;
  });
  db.$transaction.mockImplementation((ops) => Promise.all(ops));
});
afterEach(() => vi.restoreAllMocks());

describe.each(scopes)("module isolation in %s", scope => {
  it.each(MODULE_KEYS)("saves only %s, clears its fallback, and reloads the same model", async moduleKey => {
    const tenantId = scope === "platform" ? null : scope;
    const modelId = moduleKey === "embeddings" ? "embed" : "blue";
    const res = await PUT(request({ assignments: [{ tenantId, moduleKey, modelId, fallbackModelId: null }] }));
    expect(res.status).toBe(200);
    expect(rows).toEqual(initial.map(row => row.tenantId === scope && row.moduleKey === moduleKey
      ? { ...row, modelId, fallbackModelId: null } : row));
    expect(db.aIModuleAssignment.upsert).toHaveBeenCalledTimes(1);
    const read = await GET(new NextRequest(base + "?tenantId=" + scope));
    expect((await read.json()).map((r: any) => r.modelId)).toEqual(MODULE_KEYS.map(k =>
      k === moduleKey ? modelId : k === "embeddings" ? "embed" : "red"));
    const target = await resolveModelForModule(moduleKey, tenantId ?? undefined);
    expect(target?.model.id).toBe(modelId);
    expect(target?.provider.id).toBe(moduleKey === "embeddings" ? "alpha" : "beta");
  });
});

it("inherits per module, prefers canonical globals, and does not cross companies", async () => {
  rows = rows.filter(r => r.tenantId !== "one" || r.moduleKey === "chatbot");
  rows[0].modelId = "blue";
  rows[1].modelId = "green";
  const list = [{ ...rows[1], tenantId: null, modelId: "legacy" }, ...rows];
  expect(effectiveAssignment(list, "chatbot", "one")?.modelId).toBe("red");
  expect(effectiveAssignment(list, "lead_extraction", "one")?.modelId).toBe("green");
  expect(effectiveAssignment(list, "lead_extraction", "two")?.modelId).toBe("red");
  expect((await resolveModelForModule("lead_extraction", "one"))?.model.id).toBe("green");
  expect((await DELETE(request({ tenantId: "one", moduleKey: "chatbot" }, "DELETE"))).status).toBe(200);
  expect(db.aIModuleAssignment.deleteMany).toHaveBeenCalledWith({ where: { tenantId: "one", moduleKey: "chatbot" } });
  expect((await DELETE(request({ tenantId: "platform", moduleKey: "chatbot" }, "DELETE"))).status).toBe(400);
  expect(db.aIModuleAssignment.deleteMany).toHaveBeenCalledTimes(1);
});

it("does not replace a disabled company assignment with a global provider", async () => {
  db.aIModel.findUnique.mockResolvedValueOnce({ enabled: false });
  expect(await resolveModelForModule("chatbot", "one")).toBeNull();
  expect(db.aIModuleAssignment.findFirst).toHaveBeenCalledTimes(1);
});

it("rejects old all-module saves, mixed scopes, duplicate rows and invalid selections before writing", async () => {
  const r = rows[0];
  for (const body of [
    { assignments: rows.slice(0, 8) },
    { bulk: true, assignments: [r, rows[9]] },
    { bulk: true, assignments: [r, r] },
    ...[{ tenantId: "" }, { tenantId: undefined }, { tenantId: "missing" }, { moduleKey: "bad" },
      { modelId: "" }, { modelId: "missing" }, { fallbackModelId: r.modelId }, { fallbackModelId: "bad" }]
      .map(change => ({ assignments: [{ ...r, ...change }] })),
  ]) expect((await PUT(request(body))).status).toBe(400);
  db.aITenantModel.findFirst.mockResolvedValueOnce({ id: "blocked" });
  expect((await PUT(request({ assignments: [rows[8]] }))).status).toBe(400);
  expect((await defaults(request({}, "POST"))).status).toBe(400);
  expect(db.aIModuleAssignment.upsert).not.toHaveBeenCalled();
});

it("enforces embedding capability and no fallback for the Embeddings module", async () => {
  const save = (moduleKey: string, modelId: string, fallbackModelId: string | null) =>
    PUT(request({ assignments: [{ tenantId: "one", moduleKey, modelId, fallbackModelId }] }));
  expect((await save("embeddings", "blue", null)).status).toBe(400);
  expect((await save("embeddings", "embed", "red")).status).toBe(400);
  expect((await save("chatbot", "embed", null)).status).toBe(400);
  expect((await save("embeddings", "embed", null)).status).toBe(200);
});

it("allows explicit same-scope bulk recommendations in one transaction", async () => {
  expect((await PUT(request({ bulk: true, assignments: rows.slice(8, 16) }))).status).toBe(200);
  expect(db.$transaction).toHaveBeenCalledTimes(1);
  expect(db.$transaction.mock.calls[0][0]).toHaveLength(8);
});

it("isolates encrypted credentials by provider and company, including disabled and inherited keys", async () => {
  const keys = new Map<string, any>();
  const index = (key: any) => key.tenantId + "/" + key.providerId;
  db.aICredential.upsert.mockImplementation(({ where, create }) =>
    keys.set(index(where.tenantId_providerId), { ...create, updatedAt: new Date() }));
  db.aICredential.findUnique.mockImplementation(({ where }) => keys.get(index(where.tenantId_providerId)));
  db.aICredential.findMany.mockImplementation(() => Array.from(keys.values()));
  db.tenant.findMany.mockResolvedValue([{ id: "one" }, { id: "two" }]);
  for (const provider of providers) for (const scope of scopes) {
    await saveProviderCredential(provider.id, scope + provider.id, scope);
  }
  for (const provider of providers) for (const scope of scopes) {
    expect(await resolveProviderCredential(provider.id, scope)).toBe(scope + provider.id);
  }
  keys.get("one/alpha").enabled = false;
  keys.delete("two/beta");
  expect(await resolveProviderCredential("alpha", "one")).toBe("platformalpha");
  expect(await resolveProviderCredential("beta", "two")).toBe("platformbeta");
  const { statuses } = await listProviderKeyMatrix();
  expect(statuses.find(s => s.scopeId === "one" && s.providerId === "alpha")).toMatchObject({
    enabled: false, effectiveSource: "platform", inherited: false,
  });
  expect(statuses.find(s => s.scopeId === "two" && s.providerId === "beta")).toMatchObject({
    enabled: true, effectiveSource: "platform", inherited: true,
  });
});
