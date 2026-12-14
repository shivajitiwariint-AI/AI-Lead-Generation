import { freeOnly, costBlock } from "@/lib/ai/discovery-policy";
import { requestWorkerCompletion } from "@/lib/ollama-worker";
import { prisma } from "@/lib/prisma";
import { decryptSecret, maskSecret } from "@/lib/encryption";
import { getAuthContext } from "@/lib/auth-helpers";
import { recordAudit } from "@/lib/activity";
import { mockGenerate, estimateTokens } from "@/lib/ai/mock-engine";
import { isAIEnabled, isAITenantEnabled, isModelEnabledForTenant } from "@/lib/ai/settings";
import { getTenantPlanLimits, tenantAiAccessBlocked } from "@/lib/plan-limits";
import { evaluateAiQuota, normalizeQuota, quotaMessage, strictestLimit } from "@/lib/ai-quota";
import { withDbRetry } from "@/lib/db-retry";
import type { Prisma } from "@prisma/client";
import {
  resolveProviderCredential,
  saveProviderCredential,
} from "@/lib/ai/credentials";
import { randomUUID } from "crypto";

export type AIProviderKey =
  | "anthropic"
  | "google_gemini"
  | "xai_grok"
  | "ollama"
  | "openai"
  | "groq";

export type AIModuleKey =
  | "chatbot"
  | "lead_extraction"
  | "lead_qualification"
  | "company_research"
  | "complex_analysis"
  | "email_drafting"
  | "conversation_summary"
  | "embeddings";

export interface AIProviderConfig {
  id: string;
  providerKey: string;
  displayName: string;
  enabled: boolean;
}

export interface AIModelConfig {
  id: string;
  providerId: string;
  modelKey: string;
  displayName: string;
  capabilities: string[];
  enabled: boolean;
}

export interface AIModuleAssignment {
  moduleKey: AIModuleKey;
  modelId: string;
  fallbackModelId?: string;
}

export interface GenerateTextInput {
  prompt: string;
  systemPrompt?: string;
  temperature?: number;
  maxTokens?: number;
  tenantId?: string;
  moduleKey: AIModuleKey;
}

export interface GenerateTextResult {
  text: string;
  modelId: string;
  providerKey: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCost: number;
  requestId: string;
}

export interface AICredentialStore {
  providerId: string;
  encryptedSecret: string;
  keyVersion: number;
}

/** Inherit a global model only when this module has no company override.
 * Order the canonical global row ahead of legacy NULL rows in MySQL.
 */
export async function resolveModelForModule(
  moduleKey: AIModuleKey,
  tenantId?: string
): Promise<{ model: AIModelConfig; provider: AIProviderConfig } | null> {
  const company = tenantId && tenantId !== "platform"
    ? await prisma.aIModuleAssignment.findFirst({ where: { tenantId, moduleKey } })
    : null;
  const assignment = company ?? await prisma.aIModuleAssignment.findFirst({
    where: { moduleKey, OR: [{ tenantId: "platform" }, { tenantId: null }] },
    orderBy: [{ tenantId: "desc" }, { updatedAt: "desc" }, { id: "asc" }],
  });
  if (!assignment) return null;
  const model = await prisma.aIModel.findUnique({ where: { id: assignment.modelId } });
  if (!model?.enabled || !await isModelEnabledForTenant(tenantId, model)) return null;
  const provider = await prisma.aIProvider.findUnique({ where: { id: model.providerId } });
  if (!provider?.enabled) return null;
  return {
    model: {
      id: model.id, providerId: model.providerId, modelKey: model.modelKey,
      displayName: model.displayName, capabilities: (model.capabilities as string[]) ?? [],
      enabled: model.enabled,
    },
    provider: {
      id: provider.id, providerKey: provider.providerKey,
      displayName: provider.displayName, enabled: provider.enabled,
    },
  };
}

/**
 * Get decrypted API key for a provider (tenant-specific or platform-level)
 */
export async function getProviderCredential(
  providerId: string,
  tenantId?: string
): Promise<string | null> {
  return resolveProviderCredential(providerId, tenantId);
}

/**
 * Store (encrypt) a provider API key
 */
export async function storeProviderCredential(
  providerId: string,
  secret: string,
  tenantId?: string
) {
  return saveProviderCredential(providerId, secret, tenantId);
}

/**
 * Mask a stored credential for display
 */
export function getMaskedCredential(encryptedSecret: string): string {
  try {
    const decrypted = decryptSecret(encryptedSecret);
    return maskSecret(decrypted);
  } catch {
    return "****";
  }
}

/**
 * Record AI usage for cost tracking
 */
export async function recordAIUsage(params: {
  tenantId: string;
  providerId: string;
  modelId: string;
  inputTokens: number;
  outputTokens: number;
  requestId?: string;
  localInference?: boolean;
  /** Reservation row created by reserveAiRequest (updated, not duplicated). */
  reservationId?: string | null;
}) {
  if (params.reservationId) {
    await prisma.aIUsageLog.update({
      where: { id: params.reservationId },
      data: {
        providerId: params.providerId,
        modelId: params.modelId,
        inputTokens: params.inputTokens,
        outputTokens: params.outputTokens,
        requestId: params.requestId ?? null,
      },
    });
  } else {
    await prisma.aIUsageLog.create({
      data: {
        tenantId: params.tenantId,
        providerId: params.providerId,
        modelId: params.modelId,
        inputTokens: params.inputTokens,
        outputTokens: params.outputTokens,
        requestId: params.requestId ?? null,
      },
    });
  }

  // Estimate cost (simple placeholder; real pricing varies by model)
  const estimatedCost = params.localInference ? 0 :
    (params.inputTokens * 0.001 + params.outputTokens * 0.002) / 1000;

  await prisma.aICostLog.create({
    data: {
      tenantId: params.tenantId,
      providerId: params.providerId,
      modelId: params.modelId,
      estimatedCost,
    },
  });
}

/**
 * Check if tenant is within budget (requirement 10: Super Admin usage limits).
 * Reads the persisted AIBudget (tenant-specific first, then platform default);
 * falls back to a $100 monthly default when nothing is configured.
 */
export interface BudgetStatus {
  withinBudget: boolean;
  currentMonthCost: number;
  currentMonthTokens: number;
  budgetLimit: number;
  tokenLimit?: number;
  usageRatio: number;
  alertThreshold: number;
  enforce: boolean;
  /** Subscription-plan quotas (always enforced, independent of `enforce`). */
  planTokenLimit: number | null;
  planRequestLimit: number | null;
  currentMonthRequests: number;
  subscriptionQuotaExhausted: boolean;
  quotaReason: "requests" | "tokens" | null;
}

export async function checkBudget(
  tenantId: string,
  client: Prisma.TransactionClient | typeof prisma = prisma,
  preset?: {
    usageLogs: Array<{ inputTokens: number; outputTokens: number }>;
    costLogs: Array<{ estimatedCost: unknown }>;
  }
): Promise<BudgetStatus> {
  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  startOfMonth.setHours(0, 0, 0, 0);

  const [budget, costLogs, usageLogs, planLimits] = await Promise.all([
    client.aIBudget.findFirst({
      where: { OR: [{ tenantId }, { tenantId: null }] },
      orderBy: { tenantId: "desc" }, // tenant-specific row first (null sorts last in MySQL DESC)
    }),
    preset
      ? Promise.resolve(preset.costLogs)
      : client.aICostLog.findMany({
          where: { tenantId, createdAt: { gte: startOfMonth } },
          select: { estimatedCost: true },
        }),
    preset
      ? Promise.resolve(preset.usageLogs)
      : client.aIUsageLog.findMany({
          where: { tenantId, createdAt: { gte: startOfMonth } },
          select: { inputTokens: true, outputTokens: true },
        }),
    getTenantPlanLimits(tenantId, client).catch(() => null),
  ]);

  const currentMonthCost = costLogs.reduce(
    (sum, log) => sum + Number(log.estimatedCost),
    0
  );
  const currentMonthTokens = usageLogs.reduce(
    (sum, log) => sum + log.inputTokens + log.outputTokens,
    0
  );
  const currentMonthRequests = usageLogs.length;

  const budgetLimit = budget?.monthlyCostLimit != null ? Number(budget.monthlyCostLimit) : 100;
  const planTokenLimit = normalizeQuota(planLimits?.aiTokensMonthly);
  const planRequestLimit = normalizeQuota(planLimits?.aiRequestsMonthly);
  const budgetTokenLimit =
    budget?.monthlyTokenLimit != null ? normalizeQuota(budget.monthlyTokenLimit) : null;
  const tokenLimit = strictestLimit(budgetTokenLimit, planTokenLimit);
  const alertThreshold = budget?.alertThreshold ?? 0.8;
  const enforce = budget?.enforce ?? false;

  // Plan quotas are subscription entitlements: they are exhausted when the
  // limit is 0 or the usage reached it, regardless of the AIBudget.enforce flag.
  const quota = evaluateAiQuota({
    requestLimit: planRequestLimit,
    tokenLimit: planTokenLimit,
    usedRequests: currentMonthRequests,
    usedTokens: currentMonthTokens,
  });

  const withinBudget =
    currentMonthCost < budgetLimit &&
    (tokenLimit == null || currentMonthTokens < tokenLimit) &&
    !quota.exhausted;

  return {
    withinBudget,
    currentMonthCost,
    currentMonthTokens,
    budgetLimit,
    tokenLimit: tokenLimit ?? undefined,
    usageRatio: budgetLimit > 0 ? currentMonthCost / budgetLimit : 0,
    alertThreshold,
    enforce,
    planTokenLimit,
    planRequestLimit,
    currentMonthRequests,
    subscriptionQuotaExhausted: quota.exhausted,
    quotaReason: quota.reason,
  };
}

/** Thrown when the subscription's monthly AI quota is exhausted. */
export class AISubscriptionQuotaError extends Error {
  code = "AI_QUOTA_EXCEEDED";
  constructor(public reason: "requests" | "tokens" | null) {
    super(quotaMessage(reason));
    this.name = "AISubscriptionQuotaError";
  }
}

/**
 * Atomically reserve one AI request before any provider call.
 *
 * A per-tenant MySQL advisory lock serializes the check-and-reserve, and the
 * reservation is written as an AIUsageLog row (request id `reservation:…`,
 * prompt estimate as input tokens, requested max tokens as output). Because
 * checkBudget counts those rows, concurrent requests cannot all pass the last
 * remaining quota. The reservation is finalized with real usage after success
 * or deleted on failure/mock fallback.
 */
/**
 * Atomically reserve one AI request before any provider call.
 *
 * @internal exported for the isolated TiDB concurrency integration test.
 *
 * A pessimistic row lock on the tenant row serializes the check-and-reserve,
 * and the reservation is written as an AIUsageLog row (request id
 * `reservation:…`, prompt estimate as input tokens, requested max tokens as
 * output). Because checkBudget counts those rows, concurrent requests cannot
 * all pass the last remaining quota. The reservation is finalized with real
 * usage after success or deleted on failure/mock fallback.
 */
export async function reserveAiRequest(params: {
  tenantId: string;
  prompt: string;
  maxTokens: number;
}): Promise<string> {
  // Bounded retry on transient TiDB lock conflicts; a failed transaction is
  // rolled back, so retrying cannot double-reserve.
  return withDbRetry(() => prisma.$transaction(async (tx) => {
    // TiDB finding: MySQL GET_LOCK is NOT reliable for mutual exclusion inside
    // Prisma interactive transactions (two connections can both acquire it).
    // A pessimistic row lock on the tenant row is verified to serialize.
    await tx.$queryRaw`SELECT id FROM Tenant WHERE id = ${params.tenantId} FOR UPDATE`;
    // Locking reads of this month's usage: under TiDB's REPEATABLE READ a
    // plain SELECT would use the stale transaction snapshot and concurrent
    // requests could all pass the last remaining quota.
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);
    const [usageLogs, costLogs] = await Promise.all([
      tx.$queryRaw<Array<{ inputTokens: number; outputTokens: number }>>`
        SELECT inputTokens, outputTokens FROM AIUsageLog
        WHERE tenantId = ${params.tenantId} AND createdAt >= ${monthStart} FOR UPDATE`,
      tx.$queryRaw<Array<{ estimatedCost: unknown }>>`
        SELECT estimatedCost FROM AICostLog
        WHERE tenantId = ${params.tenantId} AND createdAt >= ${monthStart} FOR UPDATE`,
    ]);
    const budget = await checkBudget(params.tenantId, tx, { usageLogs, costLogs });
    if (budget.subscriptionQuotaExhausted) {
      throw new AISubscriptionQuotaError(budget.quotaReason);
    }
    // Project this reservation so concurrent requests cannot overshoot:
    // the reservation row counts prompt estimate + requested output tokens.
    const requestedTokens =
      estimateTokens(params.prompt) + Math.max(0, Math.floor(params.maxTokens));
    if (
      budget.planTokenLimit !== null &&
      budget.currentMonthTokens + requestedTokens > budget.planTokenLimit
    ) {
      throw new AISubscriptionQuotaError("tokens");
    }
    if (
      budget.planRequestLimit !== null &&
      budget.currentMonthRequests + 1 > budget.planRequestLimit
    ) {
      throw new AISubscriptionQuotaError("requests");
    }
    if (budget.enforce && !budget.withinBudget) {
      throw new AIBudgetExceededError(budget.currentMonthCost, budget.budgetLimit);
    }
    const reservation = await tx.aIUsageLog.create({
      data: {
        tenantId: params.tenantId,
        providerId: "",
        modelId: "",
        inputTokens: estimateTokens(params.prompt),
        outputTokens: Math.max(0, Math.floor(params.maxTokens)),
        requestId: `reservation:${randomUUID()}`,
      },
      select: { id: true },
    });
    return reservation.id;
  }, { timeout: 20000 }));
}

async function releaseAiRequest(reservationId: string): Promise<void> {
  await prisma.aIUsageLog.delete({ where: { id: reservationId } }).catch(() => {});
}

// ============================================
// Requirement 1: real text generation (provider calls + local fallback)
// ============================================

export interface ProviderTestResult {
  success: boolean;
  latency: number;
  error?: string;
  model?: string;
}

/**
 * Make a minimal real call to a provider to verify the credential + models work.
 * Tries each provider's enabled models in order and returns the first success.
 */
export async function testProviderConnection(
  providerId: string,
  tenantId?: string
): Promise<ProviderTestResult> {
  const provider = await prisma.aIProvider.findUnique({ where: { id: providerId } });
  if (!provider) {
    return { success: false, latency: 0, error: "Provider not found" };
  }

  if (provider.providerKey === "ollama") return testOllamaWorker(tenantId);

  if (await freeOnly(tenantId)) return {success:false, latency:0, error:costBlock};
  const cred = await getProviderCredential(providerId, tenantId);
  if (!cred) {
    return { success: false, latency: 0, error: "No API key configured" };
  }

  const enabled = await prisma.aIModel.findMany({
    where: { providerId, enabled: true },
    orderBy: { displayName: "asc" },
    take: 6,
  });
  if (enabled.length === 0) {
    return { success: false, latency: 0, error: "No models found for this provider" };
  }

  const start = Date.now();
  const errors: string[] = [];
  for (const model of enabled) {
    if (!await isModelEnabledForTenant(tenantId, model)) continue;
    try {
      const out = await callProvider(provider.providerKey, {
        apiKey: cred,
        modelKey: model.modelKey,
        prompt: "Reply with exactly: OK",
        temperature: 0,
        maxTokens: 1000, // reasoning models need headroom
      });
      if (out.text.trim()) {
        return { success: true, latency: Date.now() - start, model: model.modelKey };
      }
      errors.push(`${model.modelKey}: empty response`);
    } catch (err: any) {
      errors.push(`${model.modelKey}: ${String(err?.message ?? err).slice(0, 160)}`);
    }
  }
  return {
    success: false,
    latency: Date.now() - start,
    error: errors.join(" | ").slice(0, 450),
  };
}

async function testOllamaWorker(tenantId?: string, modelKey?: string) {
  const start = Date.now();
  try {
    const result = await requestWorkerCompletion({
      tenantId, modelKey, purpose: "test", prompt: "Reply with exactly: OK",
      temperature: 0, maxTokens: 64,
    });
    return {
      success: true, latency: Date.now() - start, providerKey: "ollama",
      model: result.modelKey, modelKey: result.modelKey, text: result.text.slice(0, 120),
    };
  } catch (err) {
    return {
      success: false, latency: Date.now() - start, providerKey: "ollama", modelKey,
      error: err instanceof Error ? err.message : "Ollama worker test failed",
    };
  }
}

export interface ModelTestResult {
  success: boolean;
  latency: number;
  error?: string;
  modelKey?: string;
  providerKey?: string;
  text?: string;
  inputTokens?: number;
  outputTokens?: number;
}

/**
 * Test one specific model (not just the provider) with a minimal real request.
 * Used by the admin "Test AI setup" check.
 */
export async function testModelConnection(
  modelId: string,
  tenantId?: string
): Promise<ModelTestResult> {
  if (!(await isAIEnabled())) {
    return {
      success: false,
      latency: 0,
      error: "AI is globally disabled by admin — enable it from AI Models to test",
    };
  }
  const model = await prisma.aIModel.findUnique({ where: { id: modelId } });
  if (!model) return { success: false, latency: 0, error: "Model not found" };

  const provider = await prisma.aIProvider.findUnique({
    where: { id: model.providerId },
  });
  if (!provider) return { success: false, latency: 0, error: "Provider not found" };
  if (!provider.enabled || !await isModelEnabledForTenant(tenantId, model)) {
    return {
      success: false,
      latency: 0,
      error: `${provider.displayName} / ${model.displayName} is disabled`,
    };
  }

  if (provider.providerKey === "ollama") return testOllamaWorker(tenantId, model.modelKey);

  if (await freeOnly(tenantId)) return {success:false,latency:0,error:costBlock};
  const cred =
    await getProviderCredential(provider.id, tenantId);
  if (!cred) {
    return {
      success: false,
      latency: 0,
      error: `No API key configured for ${provider.displayName}`,
    };
  }

  const start = Date.now();
  try {
    const out = await callProvider(provider.providerKey, {
      apiKey: cred,
      modelKey: model.modelKey,
      prompt: "Reply with exactly: OK",
      temperature: 0,
      maxTokens: 512, // reasoning models need headroom
    });
    if (!out.text.trim()) {
      return {
        success: false,
        latency: Date.now() - start,
        error: `${model.displayName} returned an empty response`,
        modelKey: model.modelKey,
        providerKey: provider.providerKey,
      };
    }
    return {
      success: true,
      latency: Date.now() - start,
      modelKey: model.modelKey,
      providerKey: provider.providerKey,
      text: out.text.trim().slice(0, 120),
      inputTokens: out.inputTokens,
      outputTokens: out.outputTokens,
    };
  } catch (err: any) {
    return {
      success: false,
      latency: Date.now() - start,
      error: String(err?.message ?? err).slice(0, 300),
      modelKey: model.modelKey,
      providerKey: provider.providerKey,
    };
  }
}

export class AIBudgetExceededError extends Error {
  constructor(
    public usage: number,
    public limit: number
  ) {
    super(`AI budget exceeded: $${usage.toFixed(4)} of $${limit} used this month`);
    this.name = "AIBudgetExceededError";
  }
}

/** Thrown when the workspace's subscription does not permit AI execution. */
export class AISubscriptionBlockedError extends Error {
  code = "SUBSCRIPTION_INACTIVE";
  constructor() {
    super(
      "Subscription is inactive or expired - AI requests are blocked. Renew or upgrade to continue; existing data stays available."
    );
    this.name = "AISubscriptionBlockedError";
  }
}

interface ProviderCallInput {
  apiKey: string;
  modelKey: string;
  prompt: string;
  systemPrompt?: string;
  temperature: number;
  maxTokens: number;
}

interface ProviderCallOutput {
  text: string;
  inputTokens: number;
  outputTokens: number;
}

function withTimeout(ms: number): { signal: AbortSignal; done: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, done: () => clearTimeout(timer) };
}

async function callProvider(
  providerKey: string,
  input: ProviderCallInput
): Promise<ProviderCallOutput> {
  const { signal, done } = withTimeout(30_000);
  try {
    switch (providerKey) {
      case "anthropic": {
        const res = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          signal,
          headers: {
            "x-api-key": input.apiKey,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            model: input.modelKey,
            max_tokens: input.maxTokens,
            temperature: input.temperature,
            ...(input.systemPrompt ? { system: input.systemPrompt } : {}),
            messages: [{ role: "user", content: input.prompt }],
          }),
        });
        if (!res.ok) throw new Error(`anthropic ${res.status}: ${(await res.text()).slice(0, 200)}`);
        const data = await res.json();
        return {
          text: (data.content ?? []).map((c: any) => c.text ?? "").join("\n"),
          inputTokens: data.usage?.input_tokens ?? estimateTokens(input.prompt),
          outputTokens: data.usage?.output_tokens ?? 0,
        };
      }

      case "openai":
      case "xai_grok": {
        const base = providerKey === "xai_grok" ? "https://api.x.ai/v1" : "https://api.openai.com/v1";
        const res = await fetch(`${base}/chat/completions`, {
          method: "POST",
          signal,
          headers: {
            authorization: `Bearer ${input.apiKey}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            model: input.modelKey,
            temperature: input.temperature,
            max_tokens: input.maxTokens,
            messages: [
              ...(input.systemPrompt ? [{ role: "system", content: input.systemPrompt }] : []),
              { role: "user", content: input.prompt },
            ],
          }),
        });
        if (!res.ok) throw new Error(`${providerKey} ${res.status}: ${(await res.text()).slice(0, 200)}`);
        const data = await res.json();
        return {
          text: data.choices?.[0]?.message?.content ?? "",
          inputTokens: data.usage?.prompt_tokens ?? estimateTokens(input.prompt),
          outputTokens: data.usage?.completion_tokens ?? 0,
        };
      }

      case "groq": {
        const base = "https://api.groq.com/openai/v1";
        const res = await fetch(`${base}/chat/completions`, {
          method: "POST",
          signal,
          headers: {
            authorization: `Bearer ${input.apiKey}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            model: input.modelKey,
            temperature: input.temperature,
            max_tokens: input.maxTokens,
            messages: [
              ...(input.systemPrompt ? [{ role: "system", content: input.systemPrompt }] : []),
              { role: "user", content: input.prompt },
            ],
          }),
        });
        if (!res.ok) throw new Error(`groq ${res.status}: ${(await res.text()).slice(0, 200)}`);
        const data = await res.json();
        return {
          text: data.choices?.[0]?.message?.content ?? "",
          inputTokens: data.usage?.prompt_tokens ?? estimateTokens(input.prompt),
          outputTokens: data.usage?.completion_tokens ?? 0,
        };
      }

      case "google_gemini": {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          input.modelKey
        )}:generateContent?key=${encodeURIComponent(input.apiKey)}`;
        const res = await fetch(url, {
          method: "POST",
          signal,
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: input.prompt }] }],
            ...(input.systemPrompt
              ? { systemInstruction: { parts: [{ text: input.systemPrompt }] } }
              : {}),
            generationConfig: { temperature: input.temperature, maxOutputTokens: input.maxTokens },
          }),
        });
        if (!res.ok) throw new Error(`gemini ${res.status}: ${(await res.text()).slice(0, 200)}`);
        const data = await res.json();
        const parts = data.candidates?.[0]?.content?.parts ?? [];
        return {
          text: parts.map((p: any) => p.text ?? "").join("\n"),
          inputTokens: data.usageMetadata?.promptTokenCount ?? estimateTokens(input.prompt),
          outputTokens: data.usageMetadata?.candidatesTokenCount ?? 0,
        };
      }

      default:
        throw new Error(`unsupported provider: ${providerKey}`);
    }
  } finally {
    done();
  }
}

export interface GenerateTextOutput extends GenerateTextResult {
  mock: boolean;
  fallbackReason?: "no_model_assignment" | "no_api_key" | "provider_error" | "globally_disabled";
}

/**
 * Generate text for a module. Resolves the tenant's model assignment, calls
 * the real provider when a credential exists (DB credential or env key), and
 * falls back to the deterministic local engine otherwise so every feature
 * works end-to-end without keys. Records usage + an `ai.generate` audit event.
 */
export async function generateText(
  input: GenerateTextInput
): Promise<GenerateTextOutput> {
  const {
    moduleKey,
    prompt,
    systemPrompt,
    temperature = 0.4,
    maxTokens = 1500,
    tenantId,
  } = input;
  const requestId = randomUUID();

  // Global kill-switch: never call a paid provider while disabled (local mock only).
  if (!(await isAIEnabled()) || !(await isAITenantEnabled(tenantId))) {
    const text = mockGenerate(moduleKey, prompt, systemPrompt);
    const inputTokens = estimateTokens(prompt);
    const outputTokens = estimateTokens(text);
    if (tenantId) {
      await recordAudit({
        tenantId,
        actorType: "system",
        action: "ai.global_disabled",
        category: "ai",
        metadata: { moduleKey, requestId, promptPreview: prompt.slice(0, 160) },
      }).catch(() => {});
    }
    return {
      text,
      modelId: "global-disabled",
      providerKey: "local",
      inputTokens,
      outputTokens,
      estimatedCost: 0,
      requestId,
      mock: true,
      fallbackReason: "globally_disabled" as const,
    };
  }

  // Subscription gate (S4): an expired/cancelled/suspended plan must not
  // execute AI requests, including background jobs that bypass API guards.
  // Checked before any provider call, same as the budget gate.
  if (tenantId && (await tenantAiAccessBlocked(tenantId))) {
    await recordAudit({
      tenantId,
      actorType: "system",
      action: "ai.subscription_blocked",
      category: "ai",
      metadata: { moduleKey, requestId },
    }).catch(() => {});
    throw new AISubscriptionBlockedError();
  }

  // Subscription-plan quotas + optional AIBudget are enforced atomically
  // before any provider call or worker enqueue (see reserveAiRequest).
  let reservationId: string | null = null;
  if (tenantId) {
    try {
      reservationId = await reserveAiRequest({ tenantId, prompt, maxTokens });
    } catch (err) {
      if (
        err instanceof AISubscriptionQuotaError ||
        err instanceof AIBudgetExceededError
      ) {
        await recordAudit({
          tenantId,
          actorType: "system",
          action: err instanceof AIBudgetExceededError ? "ai.budget_exceeded" : "ai.quota_blocked",
          category: "ai",
          metadata: {
            moduleKey,
            requestId,
            code: (err as any).code ?? null,
            reason: (err as any).reason ?? null,
          },
        }).catch(() => {});
      }
      throw err;
    }
  }

  let reservationFinalized = false;
  let providerAttempted = false;
  try {
    const resolved = await resolveModelForModule(moduleKey, tenantId);
  const providerKey = resolved?.provider.providerKey ?? null;
  const modelKey = resolved?.model.modelKey ?? null;

  const useWorker = providerKey === "ollama";
  if (resolved && !useWorker && await freeOnly(tenantId)) throw new Error(costBlock);
  const apiKey = resolved && providerKey && !useWorker
    ? await getProviderCredential(resolved.provider.id, tenantId)
    : null;

  let text = "";
  let inputTokens = 0;
  let outputTokens = 0;
  let mock = false;
  let fallbackReason: GenerateTextOutput["fallbackReason"];

  if (resolved && providerKey && modelKey && (useWorker || apiKey)) {
    try {
      const request = { modelKey, prompt, systemPrompt, temperature, maxTokens };
      providerAttempted = true;
      const out = useWorker
        ? await requestWorkerCompletion({ ...request, purpose: "generation", tenantId })
            .then(({ text }) => ({
              text, inputTokens: estimateTokens((systemPrompt ?? "") + prompt),
              outputTokens: estimateTokens(text),
            }))
        : await callProvider(providerKey, { ...request, apiKey: apiKey! });
      text = out.text;
      inputTokens = out.inputTokens;
      outputTokens = out.outputTokens || estimateTokens(text);
      if (!text.trim()) throw new Error("empty model response");
    } catch (err) {
      mock = true;
      fallbackReason = "provider_error";
      text = mockGenerate(moduleKey, prompt, systemPrompt);
      inputTokens = estimateTokens(prompt);
      outputTokens = estimateTokens(text);
      console.warn("[ai-gateway] Provider unavailable. Using local mock.");
    }
  } else {
    mock = true;
    fallbackReason = resolved ? "no_api_key" : "no_model_assignment";
    text = mockGenerate(moduleKey, prompt, systemPrompt);
    inputTokens = estimateTokens(prompt);
    outputTokens = estimateTokens(text);
  }

  const estimatedCost = useWorker || mock ? 0 : (inputTokens * 0.001 + outputTokens * 0.002) / 1000;

  // Usage/cost logging (only when real provider/model rows were resolved)
  if (tenantId && resolved && !mock) {
    await recordAIUsage({
      tenantId,
      localInference: useWorker,
      providerId: resolved.provider.id,
      modelId: resolved.model.id,
      inputTokens,
      outputTokens,
      requestId,
      reservationId,
    }).catch((err) => console.error("[ai-gateway] usage log failed:", err));
    reservationFinalized = true;
  }

  // Requirement 7: every AI action is visible in the live activity feed
  if (tenantId) {
    await recordAudit({
      tenantId,
      actorType: "ai",
      action: "ai.generate",
      category: "ai",
      targetType: "module",
      targetId: null,
      metadata: {
        moduleKey,
        provider: providerKey ?? "local",
        model: modelKey ?? "local-engine",
        mock,
        fallbackReason: fallbackReason ?? null,
        inputTokens,
        outputTokens,
        requestId,
        ...(useWorker ? {} : { promptPreview: prompt.slice(0, 160) }),
      },
    });
  }

  return {
    text,
    modelId: resolved?.model.id ?? "local-engine",
    providerKey: providerKey ?? "local",
    inputTokens,
    outputTokens,
    estimatedCost,
    requestId,
    mock,
    fallbackReason,
  };
  } finally {
    // Mock fallback (no provider call): release the reservation. If a provider
    // was actually attempted, the request may be billable - keep it counted
    // with the known prompt tokens instead of discarding it. Crashed requests
    // are recovered by the cron orphan cleanup.
    if (reservationId && !reservationFinalized) {
      if (providerAttempted) {
        await prisma.aIUsageLog
          .update({
            where: { id: reservationId },
            data: {
              inputTokens: estimateTokens(prompt),
              outputTokens: 0,
              requestId: `provider_failed:${reservationId}`,
            },
          })
          .catch(() => {});
      } else {
        await releaseAiRequest(reservationId);
      }
    }
  }
}
