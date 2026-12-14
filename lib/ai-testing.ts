import { prisma } from "@/lib/prisma";
import {
  checkBudget,
  testModelConnection,
  testProviderConnection,
} from "@/lib/ai-gateway";
import { envCredentialFor, normalizeScope, type CredentialSource } from "@/lib/ai/credentials";
import { recordAudit } from "@/lib/activity";
import { logger } from "@/lib/logger";
import type { IntegrationStatus } from "@/lib/integration-status";
import { classifyAiError, sanitizeAiError } from "@/lib/ai-test-classifier";
import { isEmbeddingCapable } from "@/lib/ai/model-capabilities";
import { runWorkerEmbeddingTest } from "@/lib/ollama-worker";

export { classifyAiError, sanitizeAiError };

/**
 * AI provider/model connectivity testing (Master additional requirement).
 *
 * A test makes one minimal real inference call through `callProvider` (no
 * mock/fallback engine), classifies the outcome, and stores it per credential
 * scope. CONNECTED therefore always means a live provider response. Results
 * are invalidated whenever the credential or relevant configuration changes.
 */

export interface AiTestOutcome {
  scope: string;
  targetType: "provider" | "model";
  targetId: string;
  providerId: string | null;
  providerKey: string | null;
  modelKey: string | null;
  status: IntegrationStatus;
  success: boolean;
  httpStatus: number | null;
  error: string | null;
  latencyMs: number | null;
  credentialSource: CredentialSource;
  budgetBlocked: boolean;
  testedAt: string;
}

/** A global key change affects inherited results, but company keys stay independent. */
export async function invalidateCredentialTests(providerId: string, scope: string) {
  if (scope !== "platform") return invalidateAiTests({ providerId, tenantId: scope });
  const overrides = await prisma.aICredential.findMany({
    where: { providerId, enabled: true, tenantId: { not: "platform" } },
    select: { tenantId: true },
  });
  const result = await prisma.aITestResult.deleteMany({
    where: { providerId, tenantId: { notIn: overrides.map(row => row.tenantId) } },
  });
  return result.count;
}

async function credentialSourceOf(
  providerId: string,
  providerKey: string,
  scope: string
): Promise<CredentialSource> {
  if (scope !== "platform") {
    const companyRow = await prisma.aICredential.findUnique({
      where: { tenantId_providerId: { tenantId: scope, providerId } },
      select: { enabled: true },
    });
    if (companyRow?.enabled) return "company";
  }
  const platformRow = await prisma.aICredential.findUnique({
    where: { tenantId_providerId: { tenantId: "platform", providerId } },
    select: { enabled: true },
  });
  if (platformRow?.enabled) return "platform";
  if (envCredentialFor(providerKey)) return "environment";
  return "none";
}

async function persist(outcome: AiTestOutcome): Promise<AiTestOutcome> {
  await prisma.aITestResult.upsert({
    where: {
      tenantId_targetType_targetId: {
        tenantId: outcome.scope,
        targetType: outcome.targetType,
        targetId: outcome.targetId,
      },
    },
    create: {
      tenantId: outcome.scope,
      targetType: outcome.targetType,
      targetId: outcome.targetId,
      providerId: outcome.providerId,
      status: outcome.status,
      success: outcome.success,
      httpStatus: outcome.httpStatus,
      error: outcome.error,
      latencyMs: outcome.latencyMs,
      modelKey: outcome.modelKey,
      testedAt: new Date(outcome.testedAt),
      meta: {
        providerKey: outcome.providerKey,
        credentialSource: outcome.credentialSource,
        budgetBlocked: outcome.budgetBlocked,
      },
    },
    update: {
      providerId: outcome.providerId,
      status: outcome.status,
      success: outcome.success,
      httpStatus: outcome.httpStatus,
      error: outcome.error,
      latencyMs: outcome.latencyMs,
      modelKey: outcome.modelKey,
      testedAt: new Date(outcome.testedAt),
      meta: {
        providerKey: outcome.providerKey,
        credentialSource: outcome.credentialSource,
        budgetBlocked: outcome.budgetBlocked,
      },
    },
  });

  await recordAudit({
    tenantId: outcome.scope === "platform" ? null : outcome.scope,
    actorType: "user",
    action: "ai_connection_tested",
    category: "ai",
    targetType: outcome.targetType,
    targetId: outcome.targetId,
    metadata: {
      scope: outcome.scope,
      providerKey: outcome.providerKey,
      modelKey: outcome.modelKey,
      status: outcome.status,
      httpStatus: outcome.httpStatus,
      latencyMs: outcome.latencyMs,
      credentialSource: outcome.credentialSource,
      budgetBlocked: outcome.budgetBlocked,
    },
  });

  return outcome;
}

async function budgetBlocked(scope: string): Promise<boolean> {
  try {
    const budget = await checkBudget(scope);
    return Boolean(budget.enforce && !budget.withinBudget);
  } catch {
    // Budget lookup failure must not silently allow spend.
    return true;
  }
}

export async function runProviderTest(params: {
  providerId: string;
  tenantId?: string | null;
}): Promise<AiTestOutcome> {
  const scope = normalizeScope(params.tenantId);
  const provider = await prisma.aIProvider.findUnique({ where: { id: params.providerId } });
  if (!provider) throw new Error("Provider not found");

  const credentialSource = await credentialSourceOf(provider.id, provider.providerKey, scope);
  const base: Omit<AiTestOutcome, "status" | "success" | "httpStatus" | "error" | "latencyMs" | "budgetBlocked"> = {
    scope,
    targetType: "provider",
    targetId: provider.id,
    providerId: provider.id,
    providerKey: provider.providerKey,
    modelKey: null,
    credentialSource,
    testedAt: new Date().toISOString(),
  };

  if (!provider.enabled) {
    return persist({
      ...base,
      status: "DISABLED",
      success: false,
      httpStatus: null,
      error: "Provider is disabled",
      latencyMs: null,
      budgetBlocked: false,
    });
  }
  if (credentialSource === "none") {
    return persist({
      ...base,
      status: "NOT_CONFIGURED",
      success: false,
      httpStatus: null,
      error: "No API key configured for this provider",
      latencyMs: null,
      budgetBlocked: false,
    });
  }
  if (await budgetBlocked(scope)) {
    return persist({
      ...base,
      status: "QUOTA_EXCEEDED",
      success: false,
      httpStatus: null,
      error: "AI budget exhausted for this scope - no test call was made",
      latencyMs: null,
      budgetBlocked: true,
    });
  }

  const result = await testProviderConnection(
    provider.id,
    scope === "platform" ? undefined : scope
  );
  const classified = result.success
    ? { status: "CONNECTED" as IntegrationStatus, httpStatus: 200 }
    : classifyAiError(result.error);

  logger.info("AI provider tested", {
    providerKey: provider.providerKey,
    scope,
    status: classified.status,
    latencyMs: result.latency,
  });

  return persist({
    ...base,
    status: classified.status,
    success: result.success,
    httpStatus: classified.httpStatus,
    error: result.success ? null : sanitizeAiError(result.error),
    latencyMs: result.latency,
    modelKey: result.model ?? null,
    budgetBlocked: false,
  });
}

export async function runModelTest(params: {
  modelId: string;
  tenantId?: string | null;
}): Promise<AiTestOutcome> {
  const scope = normalizeScope(params.tenantId);
  const model = await prisma.aIModel.findUnique({ where: { id: params.modelId } });
  if (!model) throw new Error("Model not found");
  const provider = await prisma.aIProvider.findUnique({ where: { id: model.providerId } });

  const credentialSource = provider
    ? await credentialSourceOf(provider.id, provider.providerKey, scope)
    : "none";
  const base: Omit<AiTestOutcome, "status" | "success" | "httpStatus" | "error" | "latencyMs" | "budgetBlocked"> = {
    scope,
    targetType: "model",
    targetId: model.id,
    providerId: model.providerId,
    providerKey: provider?.providerKey ?? null,
    modelKey: model.modelKey,
    credentialSource,
    testedAt: new Date().toISOString(),
  };

  if (!model.enabled || (provider && !provider.enabled)) {
    return persist({
      ...base,
      status: "DISABLED",
      success: false,
      httpStatus: null,
      error: "This model or its provider is disabled",
      latencyMs: null,
      budgetBlocked: false,
    });
  }
  if (credentialSource === "none") {
    return persist({
      ...base,
      status: "NOT_CONFIGURED",
      success: false,
      httpStatus: null,
      error: "No API key configured for this provider",
      latencyMs: null,
      budgetBlocked: false,
    });
  }
  if (await budgetBlocked(scope)) {
    return persist({
      ...base,
      status: "QUOTA_EXCEEDED",
      success: false,
      httpStatus: null,
      error: "AI budget exhausted for this scope - no test call was made",
      latencyMs: null,
      budgetBlocked: true,
    });
  }

  // Embedding models must be verified with an actual embedding request, not
  // a chat completion (which they cannot serve).
  if (isEmbeddingCapable(model)) {
    if (provider?.providerKey !== "ollama") {
      return persist({
        ...base,
        status: "MODEL_UNAVAILABLE",
        success: false,
        httpStatus: null,
        error: "Embedding tests are only implemented for the local Ollama worker.",
        latencyMs: null,
        budgetBlocked: false,
      });
    }
    const embedding = await runWorkerEmbeddingTest({
      tenantId: scope,
      actorId: null,
      modelKey: model.modelKey,
    });
    const classified = embedding.ok
      ? { status: "CONNECTED" as IntegrationStatus, httpStatus: 200 }
      : classifyAiError(embedding.error);
    return persist({
      ...base,
      status: classified.status,
      success: embedding.ok,
      httpStatus: classified.httpStatus,
      error: embedding.ok ? null : sanitizeAiError(embedding.error),
      latencyMs: embedding.latencyMs,
      modelKey: embedding.dimensions
        ? `${model.modelKey} (${embedding.dimensions}d)`
        : model.modelKey,
      budgetBlocked: false,
    });
  }

  const result = await testModelConnection(model.id, scope === "platform" ? undefined : scope);
  const classified = result.success
    ? { status: "CONNECTED" as IntegrationStatus, httpStatus: 200 }
    : classifyAiError(result.error);

  return persist({
    ...base,
    status: classified.status,
    success: result.success,
    httpStatus: classified.httpStatus,
    error: result.success ? null : sanitizeAiError(result.error),
    latencyMs: result.latency,
    budgetBlocked: false,
  });
}

/**
 * Drop stored results after a credential/endpoint/model change. A stale
 * CONNECTED must never survive a key rotation.
 */
export async function invalidateAiTests(params: {
  tenantId?: string | null;
  providerId?: string | null;
  modelId?: string | null;
}): Promise<number> {
  const conditions: Record<string, unknown>[] = [];
  if (params.tenantId) conditions.push({ tenantId: params.tenantId });
  const targets: Record<string, unknown>[] = [];
  if (params.providerId) targets.push({ providerId: params.providerId });
  if (params.modelId) targets.push({ targetId: params.modelId });
  if (targets.length) conditions.push({ OR: targets });
  if (!conditions.length) return 0;
  const deleted = await prisma.aITestResult.deleteMany({ where: { AND: conditions } });
  return deleted.count;
}

export async function listAiTestResults(tenantId: string) {
  return prisma.aITestResult.findMany({
    where: { tenantId: normalizeScope(tenantId) },
    orderBy: { testedAt: "desc" },
  });
}
