// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthContext } from "@/lib/auth-helpers";
import { resolveWorkerScope } from "@/lib/ollama-scope";
import { getOllamaWorkerStatus, prepareOllamaRun, requestWorkerCompletion } from "@/lib/ollama-worker";
import { generateText, testModelConnection } from "@/lib/ai-gateway";

const db = vi.hoisted(() => ({
  tenant: { findUnique: vi.fn() },
  subscription: { findFirst: vi.fn() },
  plan: { findUnique: vi.fn() },
  localWorker: { findMany: vi.fn() },
  localWorkerControl: { findUnique: vi.fn() },
  localInferenceRun: { findMany: vi.fn(), create: vi.fn(), count: vi.fn(), findFirst: vi.fn() },
  automationJob: { create: vi.fn() },
  aIProvider: { findUnique: vi.fn() },
  aIModel: { findMany: vi.fn(), findUnique: vi.fn() },
  aIModuleAssignment: { findFirst: vi.fn() },
  aIBudget: { findFirst: vi.fn() },
  aICostLog: { findMany: vi.fn(), create: vi.fn() },
  aIUsageLog: {
    findMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/auth-helpers", () => ({}));
vi.mock("@/lib/activity", () => ({ recordAudit: vi.fn().mockResolvedValue(null) }));
vi.mock("@/lib/ai/settings", () => ({
  isAIEnabled: async () => true, isAITenantEnabled: async () => true, isModelEnabledForTenant: async () => true,
}));

const worker = {
  status: "online", ollamaReachable: true, installedModels: [{ name: "local:3b" }],
};
const model = { id: "model", providerId: "provider", modelKey: "local:3b", enabled: true, availability: "unavailable" };
const params = { tenantId: "a", purpose: "test" as const, prompt: "OK", actorId: "admin" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("No HTTP allowed")));
  db.tenant.findUnique.mockResolvedValue({ id: "b", status: "ACTIVE" });
  db.subscription.findFirst.mockResolvedValue(null);
  db.localWorker.findMany.mockResolvedValue([{ ...worker, lastHeartbeatAt: new Date() }]);
  db.localWorkerControl.findUnique.mockResolvedValue(null);
  db.localInferenceRun.findMany.mockResolvedValue([]);
  db.localInferenceRun.count.mockResolvedValue(0);
  db.localInferenceRun.create.mockResolvedValue({ id: "new-run" });
  db.localInferenceRun.findFirst.mockResolvedValue({ status: "connected", response: "real answer" });
  db.aIProvider.findUnique.mockResolvedValue({ id: "provider", providerKey: "ollama", enabled: true });
  db.aIModel.findMany.mockResolvedValue([model]);
  db.aIModel.findUnique.mockResolvedValue(model);
  db.aIModuleAssignment.findFirst.mockResolvedValue({ modelId: model.id });
  db.aIBudget.findFirst.mockResolvedValue({ enforce: false });
  db.aICostLog.findMany.mockResolvedValue([]);
  db.aIUsageLog.findMany.mockResolvedValue([]);
  db.aIUsageLog.create.mockResolvedValue({ id: "reservation" });
  db.$queryRaw.mockResolvedValue([{ acquired: 1 }]);
  db.$transaction.mockImplementation(fn => fn(db));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("worker workspace selection", () => {
  const resolve = (query: string, isSuperAdmin = false, method = "GET") =>
    resolveWorkerScope(new Request("https://app.test/api/v1/ollama/status" + query, { method }),
      { tenantId: "a", isSuperAdmin } as AuthContext);
  it("preserves default scope and rejects foreign IDs before lookup", async () => {
    expect(await resolve("")).toBe("a");
    expect(await resolve("?tenantId=a")).toBe("a");
    for (const method of ["GET", "POST", "PATCH"]) {
      expect(await resolve("?tenantId=b", false, method)).toMatchObject({ status: 403 });
    }
    expect(db.tenant.findUnique).not.toHaveBeenCalled();
  });
  it("resolves an existing company only for Super Admin", async () => {
    expect(await resolve("?tenantId=b", true)).toBe("b");
    expect(await resolve("?tenantId=b&tenantId=a", true)).toMatchObject({ status: 400 });
    db.tenant.findUnique.mockResolvedValueOnce(null);
    expect(await resolve("?tenantId=unknown", true)).toMatchObject({ status: 404 });
    db.tenant.findUnique.mockResolvedValueOnce({ id: "b", status: "SUSPENDED" });
    expect(await resolve("?tenantId=b", true, "POST")).toMatchObject({ status: 403 });
  });
  it("uses current inventory and limits cross-workspace history to tests", async () => {
    const result = await getOllamaWorkerStatus("b", true);
    expect(result.models[0].availability).toBe("available");
    expect(db.localInferenceRun.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: "b", purpose: "test" },
    }));
  });
  it.each([
    ["offline", true, 0, "WORKER_OFFLINE"],
    ["online", true, 100000, "WORKER_OFFLINE"],
    ["online", false, 0, "OLLAMA_UNREACHABLE"],
  ] as const)("rejects %s, reachable %s, age %i", async (status, ollamaReachable, age, code) => {
    db.localWorker.findMany.mockResolvedValue([{ ...worker, status, ollamaReachable, lastHeartbeatAt: new Date(Date.now() - age) }]);
    expect(await prepareOllamaRun(params)).toMatchObject({ ok: false, code });
    expect(db.automationJob.create).not.toHaveBeenCalled();
  });
  it("respects stop requests and the daily cap", async () => {
    db.localWorkerControl.findUnique.mockResolvedValueOnce({ desiredState: "stopped" });
    expect(await prepareOllamaRun(params)).toMatchObject({ code: "WORKER_OFFLINE" });
    db.localInferenceRun.count.mockResolvedValueOnce(1000000);
    expect(await prepareOllamaRun(params)).toMatchObject({ code: "QUOTA_EXCEEDED" });
    expect(db.automationJob.create).not.toHaveBeenCalled();
  });
});

describe("Ollama gateway", () => {
  it("delivers a selected model through the tenant queue at zero provider cost", async () => {
    vi.useFakeTimers();
    const pending = generateText({ tenantId: "a", moduleKey: "chatbot", systemPrompt: "rules", prompt: "question" });
    await vi.advanceTimersByTimeAsync(1100);
    expect(await pending).toMatchObject({ text: "real answer", mock: false, estimatedCost: 0 });
    expect(db.localInferenceRun.create.mock.calls[0][0].data).toMatchObject({
      tenantId: "a", purpose: "generation", prompt: "rules\n\nquestion", modelKey: model.modelKey,
    });
    expect(db.automationJob.create.mock.calls[0][0].data).toMatchObject({
      tenantId: "a", jobType: "ollama.inference", payload: { runId: "new-run", systemLength: 5 },
    });
    expect(db.localInferenceRun.findFirst.mock.calls[0][0].where).toEqual({
      tenantId: "a", id: "new-run", purpose: "generation",
    });
    expect(db.aICostLog.create.mock.calls[0][0].data.estimatedCost).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("blocks the provider when the subscription AI request quota is exhausted", async () => {
    db.subscription.findFirst.mockResolvedValue({
      planId: "plan",
      entitlementsOverride: null,
      status: "ACTIVE",
      currentPeriodEnd: new Date(Date.now() + 86400000),
      cancelAtPeriodEnd: false,
    });
    db.plan.findUnique.mockResolvedValue({
      slug: "starter",
      priceMonthly: 1499,
      limits: { aiRequestsMonthly: 0 },
    });
    await expect(
      generateText({ tenantId: "a", moduleKey: "chatbot", prompt: "question" })
    ).rejects.toMatchObject({ code: "AI_QUOTA_EXCEEDED" });
    expect(db.localInferenceRun.create).not.toHaveBeenCalled();
    expect(db.automationJob.create).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("tests a model installed here even when the shared catalogue is stale", async () => {
    vi.useFakeTimers();
    const result = testModelConnection(model.id, "a");
    await vi.advanceTimersByTimeAsync(1100);
    expect(await result).toMatchObject({ success: true, modelKey: model.modelKey });
    expect(fetch).not.toHaveBeenCalled();
  });
  it("never falls through to HTTP or another model on a missing assignment target", async () => {
    await expect(requestWorkerCompletion({ ...params, modelKey: "missing", temperature: 0, maxTokens: 5 }))
      .rejects.toThrow(/not installed/);
    expect(db.automationJob.create).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
});
