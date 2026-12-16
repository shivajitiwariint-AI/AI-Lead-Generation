import { prisma } from "@/lib/prisma";
import { isAIEnabled, isAITenantEnabled, isModelEnabledForTenant } from "@/lib/ai/settings";
import { isChatCapable, isEmbeddingCapable } from "@/lib/ai/model-capabilities";
import type { IntegrationStatus } from "@/lib/integration-status";

/**
 * Ollama local-worker bridge (Master task).
 *
 * The deployed Vercel app can never reach the owner's 127.0.0.1:11434. Instead
 * a trusted worker on the owner's machine polls the TiDB job queue outbound,
 * runs inference locally and writes validated results back. This module holds
 * the pure decision logic plus the tenant-scoped DB helpers used by the APIs.
 */

export const OLLAMA_PROVIDER_KEY = "ollama";
export const DEFAULT_OLLAMA_BASE_URL = "http://127.0.0.1:11434";
export const WORKER_ONLINE_WINDOW_MS = 90_000;
export const OLLAMA_SYNC_JOB = "ollama.sync_models";
export const OLLAMA_INFERENCE_JOB = "ollama.inference";

export type WorkerDesiredState = "running" | "stopped";

export const WORKER_DESIRED_STATES: WorkerDesiredState[] = ["running", "stopped"];

export function isWorkerDesiredState(value: unknown): value is WorkerDesiredState {
  return value === "running" || value === "stopped";
}

/**
 * What a local supervisor should do given the desired state and whether the
 * worker process is alive. Pure and unit-tested.
 */
export function superviseDecision(params: {
  desiredState: WorkerDesiredState;
  workerAlive: boolean;
}): "start" | "stop" | "none" {
  if (params.desiredState === "running") return params.workerAlive ? "none" : "start";
  return params.workerAlive ? "stop" : "none";
}

/** Desired worker state for a workspace (default: running). */
export async function getLocalWorkerDesiredState(tenantId: string): Promise<WorkerDesiredState> {
  const row = await prisma.localWorkerControl.findUnique({
    where: { tenantId },
    select: { desiredState: true },
  });
  return isWorkerDesiredState(row?.desiredState) ? row!.desiredState : "running";
}

/** Super Admin Start/Stop control. The local supervisor enforces it. */
export async function setLocalWorkerDesiredState(params: {
  tenantId: string;
  desiredState: WorkerDesiredState;
  actorId: string | null;
}): Promise<WorkerDesiredState> {
  const row = await prisma.localWorkerControl.upsert({
    where: { tenantId: params.tenantId },
    create: {
      tenantId: params.tenantId,
      desiredState: params.desiredState,
      updatedBy: params.actorId,
    },
    update: { desiredState: params.desiredState, updatedBy: params.actorId },
  });
  return isWorkerDesiredState(row.desiredState) ? row.desiredState : "running";
}

export interface OllamaInstalledModel {
  name: string;
  size: number | null;
  modifiedAt: string | null;
  family: string | null;
  parameterSize: string | null;
  capabilities: string[];
}

/** `GET /api/tags` -> installed models (no invented entries). */
export function parseOllamaTags(payload: unknown): OllamaInstalledModel[] {
  const models = Array.isArray((payload as any)?.models) ? (payload as any).models : [];
  const out: OllamaInstalledModel[] = [];
  for (const model of models) {
    const name = String(model?.name ?? model?.model ?? "").trim();
    if (!name) continue;
    out.push({
      name,
      size: typeof model?.size === "number" ? model.size : null,
      modifiedAt: model?.modified_at ? String(model.modified_at) : null,
      family: model?.details?.family ? String(model.details.family) : null,
      parameterSize: model?.details?.parameter_size
        ? String(model.details.parameter_size)
        : null,
      capabilities: Array.isArray(model?.capabilities)
        ? model.capabilities.map((c: unknown) => String(c))
        : [],
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** A worker is online only while its heartbeat is fresh. */
export function workerOnline(
  lastHeartbeatAt: Date | string | null | undefined,
  now: Date = new Date()
): boolean {
  if (!lastHeartbeatAt) return false;
  const at = lastHeartbeatAt instanceof Date ? lastHeartbeatAt : new Date(lastHeartbeatAt);
  if (Number.isNaN(at.getTime())) return false;
  return now.getTime() - at.getTime() <= WORKER_ONLINE_WINDOW_MS;
}

/**
 * Pick the effective worker row among recent rows for a tenant. A short-lived
 * `--once`/`--status` invocation heartbeats then marks its own row offline;
 * that fresh-but-offline row must not mask a concurrently running loop
 * worker (or vice versa). Prefer any online+fresh row; fall back to the
 * freshest row for display purposes.
 */
export function pickOnlineWorker<T extends { status: string; lastHeartbeatAt: Date | string | null }>(
  rows: T[],
  now: Date = new Date()
): T | null {
  if (!rows.length) return null;
  return (
    rows.find((row) => row.status === "online" && workerOnline(row.lastHeartbeatAt, now)) ?? rows[0]
  );
}

/**
 * Pick the model for a worker inference test: prefer an installed model that
 * the database marks available, else the first installed model. Never returns
 * a model the worker does not have.
 */
export function selectTestModel(
  installed: OllamaInstalledModel[],
  dbModels: Array<{ modelKey: string; availability?: string | null }>
): string | null {
  if (installed.length === 0) return null;
  // Chat selection must never pick an embedding-only model when a chat
  // model is installed (live regression: nomic-embed-text sorted first).
  const chatInstalled = installed.filter((m) =>
    isChatCapable({ modelKey: m.name, capabilities: m.capabilities })
  );
  const pool = chatInstalled.length ? chatInstalled : installed;
  const available = new Set(
    dbModels.filter((m) => m.availability === "available").map((m) => m.modelKey)
  );
  return pool.find((m) => available.has(m.name))?.name ?? pool[0].name;
}

/**
 * Pick an embedding-capable installed model. Chat-only models are never
 * considered, so the Embeddings module cannot be pointed at qwen2.5:3b.
 */
export function selectEmbeddingModel(
  installed: OllamaInstalledModel[],
  dbModels: Array<{ modelKey: string; availability?: string | null }> = []
): string | null {
  const candidates = installed.filter((m) =>
    isEmbeddingCapable({ modelKey: m.name, capabilities: m.capabilities })
  );
  if (candidates.length === 0) return null;
  const available = new Set(
    dbModels.filter((m) => m.availability === "available").map((m) => m.modelKey)
  );
  return candidates.find((m) => available.has(m.name))?.name ?? candidates[0].name;
}

export interface EmbeddingValidation {
  valid: boolean;
  dimensions: number | null;
  count: number;
  sample: number[];
  error?: string;
}

/**
 * Validate an Ollama `/api/embed` response: at least one vector, all values
 * finite numbers, and a stable dimension across vectors.
 */
export function parseOllamaEmbedResponse(payload: unknown): EmbeddingValidation {
  const embeddings = Array.isArray((payload as any)?.embeddings)
    ? ((payload as any).embeddings as unknown[])
    : [];
  if (embeddings.length === 0) {
    return { valid: false, dimensions: null, count: 0, sample: [], error: "No embeddings returned" };
  }
  const first = embeddings[0];
  if (!Array.isArray(first) || first.length === 0) {
    return { valid: false, dimensions: null, count: embeddings.length, sample: [], error: "Embedding is empty" };
  }
  if (!first.every((value) => typeof value === "number" && Number.isFinite(value))) {
    return {
      valid: false,
      dimensions: null,
      count: embeddings.length,
      sample: [],
      error: "Embedding contains non-numeric values",
    };
  }
  const dimensions = first.length;
  const inconsistent = embeddings.some(
    (vector) => !Array.isArray(vector) || vector.length !== dimensions
  );
  if (inconsistent) {
    return {
      valid: false,
      dimensions,
      count: embeddings.length,
      sample: [],
      error: "Embeddings have inconsistent dimensions",
    };
  }
  return {
    valid: true,
    dimensions,
    count: embeddings.length,
    sample: (first as number[]).slice(0, 5),
  };
}

/**
 * Classify a real Ollama call outcome. `fetch failed`/connection refused is a
 * network problem, a missing model is a model problem, everything else is an
 * inference failure - they are never conflated.
 */
export function classifyOllamaInference(input: {
  ok: boolean;
  httpStatus?: number | null;
  error?: string | null;
}): IntegrationStatus {
  if (input.ok) return "CONNECTED";
  const text = String(input.error ?? "").toLowerCase();
  if (
    input.httpStatus === null ||
    input.httpStatus === undefined ||
    /fetch failed|econnrefused|econnreset|enotfound|etimedout|network|socket hang up|timed out/.test(text)
  ) {
    if (/model.*(not found|does not exist)|no such model/.test(text)) return "MODEL_UNAVAILABLE";
    return "NETWORK_ERROR";
  }
  if (input.httpStatus === 401) return "UNAUTHORIZED";
  if (input.httpStatus === 403) return "PERMISSION_DENIED";
  if (input.httpStatus === 429) return "RATE_LIMITED";
  if (input.httpStatus === 404 || /model.*(not found|does not exist)|no such model/.test(text)) {
    return "MODEL_UNAVAILABLE";
  }
  return "CONNECTION_FAILED";
}

export function ollamaDailyRunCap(env: Record<string, string | undefined> = process.env): number {
  const parsed = parseInt((env.OLLAMA_RUNS_DAILY_CAP ?? "").trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 200;
}

/** Strip key-like strings/control characters from Ollama errors. */
export function sanitizeOllamaError(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value)
    .replace(/\b(?:sk|key|tok|gsk|xai)[-_][A-Za-z0-9_-]{8,}\b/g, "[redacted]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]")
    .replace(/[\u0000-\u001f]+/g, " ");
  const clean = text.replace(/\s+/g, " ").trim();
  return clean ? clean.slice(0, 400) : null;
}

// ---------------------------------------------------------------------
// DB helpers (server)
// ---------------------------------------------------------------------

// The global card needs only workspace IDs and heartbeat state, never company prompts.
export async function registeredWorkerScopes(platformId: string) {
  const rows = await prisma.localWorker.findMany({
    where: { tenantId: { not: platformId } },
    orderBy: { lastHeartbeatAt: "desc" },
    distinct: ["tenantId"],
    select: { tenantId: true, status: true, lastHeartbeatAt: true },
  });
  return rows.map(row => ({
    tenantId: row.tenantId,
    online: row.status === "online" && workerOnline(row.lastHeartbeatAt),
  }));
}

export async function getOllamaWorkerStatus(tenantId: string, testsOnly = false) {
  const provider = await prisma.aIProvider.findUnique({
    where: { providerKey: OLLAMA_PROVIDER_KEY },
    select: { id: true, enabled: true, displayName: true },
  });
  const [workers, models, runs] = await Promise.all([
    prisma.localWorker.findMany({
      where: { tenantId },
      orderBy: { lastHeartbeatAt: "desc" },
      take: 5,
    }),
    prisma.aIModel.findMany({
      where: provider ? { providerId: provider.id } : { id: "__none__" },
      orderBy: { modelKey: "asc" },
      select: {
        id: true,
        modelKey: true,
        displayName: true,
        enabled: true,
        availability: true,
        availabilityReason: true,
        lastSeenAt: true,
      },
    }),
    prisma.localInferenceRun.findMany({
      where: { tenantId, purpose: testsOnly ? "test" : { not: "generation" } },
      select: { id: true, modelKey: true, purpose: true, status: true, error: true,
        response: true, latencyMs: true, createdAt: true, finishedAt: true },
      orderBy: { createdAt: "desc" },
      take: 8,
    }),
  ]);

  const worker = pickOnlineWorker(workers);
  const online = worker?.status === "online" && workerOnline(worker.lastHeartbeatAt);
  const installed = parseOllamaTags({ models: worker?.installedModels });
  const known = online && worker.ollamaReachable;
  const names = new Set(installed.map(model => model.name));

  return {
    worker: worker
      ? {
          id: worker.id,
          workerId: worker.workerId,
          online,
          status: online ? "online" : "offline",
          ollamaBaseUrl: worker.ollamaBaseUrl,
          ollamaReachable: worker.ollamaReachable,
          installedModels: installed,
          lastHeartbeatAt: worker.lastHeartbeatAt?.toISOString() ?? null,
          lastError: sanitizeOllamaError(worker.lastError),
        }
      : null,
    desiredState: await getLocalWorkerDesiredState(tenantId),
    provider,
    // The shared catalogue may have been synced by a different company's worker.
    models: models.map(model => ({
      ...model,
      availability: !known ? "unknown" : names.has(model.modelKey) ? "available" : "unavailable",
      availabilityReason: known && !names.has(model.modelKey) ? "Missing on this worker" : null,
    })),
    installedModels: installed,
    latestRuns: runs.map((run) => ({
      id: run.id,
      modelKey: run.modelKey,
      purpose: run.purpose,
      status: run.status,
      error: sanitizeOllamaError(run.error),
      response: run.response,
      latencyMs: run.latencyMs,
      createdAt: run.createdAt.toISOString(),
      finishedAt: run.finishedAt?.toISOString() ?? null,
    })),
  };
}

export async function countOllamaRunsToday(tenantId: string): Promise<number> {
  const dayStart = startOfUtcDay(new Date());
  return prisma.localInferenceRun.count({
    where: { tenantId, createdAt: { gte: dayStart } },
  });
}

function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export async function enqueueOllamaSync(tenantId: string) {
  return prisma.automationJob.create({
    data: {
      tenantId,
      jobType: OLLAMA_SYNC_JOB,
      status: "pending",
      runAt: new Date(),
      payload: {},
    },
  });
}

export async function enqueueOllamaInference(params: {
  tenantId: string;
  actorId: string | null;
  modelKey: string;
  prompt: string;
  purpose?: string;
  options?: WorkerGenerationOptions;
}) {
  return prisma.$transaction(async (tx) => {
    const run = await tx.localInferenceRun.create({
      data: {
        tenantId: params.tenantId,
        modelKey: params.modelKey.slice(0, 200),
        purpose: (params.purpose ?? "test").slice(0, 50),
        status: "queued",
        prompt: params.prompt,
        requestedBy: params.actorId,
      },
    });
    await tx.automationJob.create({
      data: {
        tenantId: params.tenantId,
        jobType: OLLAMA_INFERENCE_JOB,
        status: "pending",
        runAt: new Date(),
        payload: { runId: run.id, ...params.options },
      },
    });
    return run;
  });
}

type WorkerGenerationOptions = {
  systemLength: number;
  temperature: number;
  maxTokens: number;
};

export const OLLAMA_RUN_PURPOSES = [
  "test",
  "research",
  "qualification",
  "email_drafting",
  "chat",
  "embeddings",
] as const;

export type OllamaRunPurpose = (typeof OLLAMA_RUN_PURPOSES)[number];

export function isOllamaRunPurpose(value: string): value is OllamaRunPurpose {
  return (OLLAMA_RUN_PURPOSES as readonly string[]).includes(value);
}

export interface PromptLeadFacts {
  name: string;
  company?: string | null;
  industry?: string | null;
  location?: string | null;
  website?: string | null;
  requirement?: string | null;
  observedRequirement?: string | null;
  inferredRequirement?: string | null;
  status: string;
  score?: number | null;
  aiSummary?: string | null;
}

const PURPOSE_INSTRUCTION: Record<string, string> = {
  research:
    "Summarize what is known about this prospect and list the most useful next research questions. Clearly separate observed facts from inferences.",
  qualification:
    "Assess fit, interest, urgency and information completeness (0-100 each) with a one-line justification each. Base every judgment on the facts below.",
  email_drafting:
    "Draft a short, specific first outreach email (Subject + body) for this prospect. Reference only the facts below and never invent budget, deadlines or needs.",
  chat: "Answer the request using the facts below.",
};

/**
 * Build a prompt from stored lead facts only. Unknown fields are omitted - the
 * model is explicitly told not to invent them.
 */
export function buildLeadPrompt(lead: PromptLeadFacts, purpose: string): string {
  const facts = [
    `Name: ${lead.name}`,
    lead.company ? `Company: ${lead.company}` : null,
    lead.industry ? `Industry: ${lead.industry}` : null,
    lead.location ? `Location: ${lead.location}` : null,
    lead.website ? `Website: ${lead.website}` : null,
    lead.requirement ? `Stated requirement: ${lead.requirement}` : null,
    lead.observedRequirement ? `Observed requirement: ${lead.observedRequirement}` : null,
    lead.inferredRequirement ? `Inferred requirement (not confirmed): ${lead.inferredRequirement}` : null,
    `Pipeline status: ${lead.status}`,
    typeof lead.score === "number" ? `Current score: ${lead.score}/100` : null,
    lead.aiSummary ? `Previous AI summary: ${lead.aiSummary}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  return [
    "You are assisting a B2B sales team.",
    "Use ONLY the facts provided. If something is unknown, say it is unknown - never invent it.",
    `Task: ${PURPOSE_INSTRUCTION[purpose] ?? PURPOSE_INSTRUCTION.chat}`,
    "",
    facts,
    "",
    "Reply concisely in plain text.",
  ]
    .join("\n")
    .slice(0, 8000);
}

export type PrepareOllamaRunResult =
  | { ok: true; runId: string; modelKey: string }
  | { ok: false; code: string; message: string; httpStatus: number };

/**
 * Shared gate for worker inference: purpose support, daily cap, worker online,
 * installed-model selection. Never queues a call the worker cannot serve.
 */
export async function prepareOllamaRun(params: {
  tenantId: string;
  actorId: string | null;
  modelKey?: string | null;
  prompt: string;
  purpose: OllamaRunPurpose | "generation";
  options?: WorkerGenerationOptions;
}): Promise<PrepareOllamaRunResult> {
  const cap = ollamaDailyRunCap();
  if ((await countOllamaRunsToday(params.tenantId)) >= cap) {
    return {
      ok: false,
      code: "QUOTA_EXCEEDED",
      message: `Daily Ollama run limit reached (${cap}). Try again tomorrow.`,
      httpStatus: 429,
    };
  }

  const status = await getOllamaWorkerStatus(params.tenantId, true);
  if (!status.worker?.online || status.desiredState === "stopped") {
    return {
      ok: false,
      code: "WORKER_OFFLINE",
      message:
        "The local Ollama worker is offline. Start it on the machine running Ollama, then retry.",
      httpStatus: 409,
    };
  }

  if (!status.worker.ollamaReachable) {
    return { ok: false, code: "OLLAMA_UNREACHABLE", message: "The worker cannot reach Ollama.", httpStatus: 409 };
  }
  if (!status.provider?.enabled || !(await isAIEnabled()) || !(await isAITenantEnabled(params.tenantId))) {
    return { ok: false, code: "AI_DISABLED", message: "AI or Ollama is disabled.", httpStatus: 403 };
  }
  if (params.prompt.length > 8000) {
    return { ok: false, code: "PROMPT_TOO_LONG", message: "Ollama prompts are limited to 8000 characters.", httpStatus: 400 };
  }
  const installed = status.installedModels.filter(item =>
    !status.models.some(model => model.modelKey === item.name && !model.enabled)
  );
  const requested = params.modelKey?.trim();
  let modelKey: string | null;
  if (params.purpose === "embeddings") {
    // Embeddings: only embedding-capable installed models, and no fallback.
    modelKey = requested
      ? installed.some((m) => m.name === requested)
        ? requested
        : null
      : selectEmbeddingModel(installed, status.models);
    if (!modelKey) {
      return {
        ok: false,
        code: "MODEL_UNAVAILABLE",
        message: requested
          ? `${requested} is not installed on the local Ollama worker.`
          : "No embedding-capable Ollama model is installed on the local worker.",
        httpStatus: 409,
      };
    }
    const embeddingModel = installed.find((m) => m.name === modelKey);
    if (!isEmbeddingCapable({ modelKey, capabilities: embeddingModel?.capabilities })) {
      return {
        ok: false,
        code: "MODEL_INCOMPATIBLE",
        message: `${modelKey} cannot generate embeddings. Choose an embedding model (e.g. nomic-embed-text).`,
        httpStatus: 409,
      };
    }
  } else {
    modelKey = requested
      ? installed.some((m) => m.name === requested)
        ? requested
        : null
      : selectTestModel(installed, status.models);
    if (!modelKey) {
      return {
        ok: false,
        code: "MODEL_UNAVAILABLE",
        message: requested
          ? `${requested} is not installed on the local Ollama worker.`
          : "No Ollama model is installed on the local worker.",
        httpStatus: 409,
      };
    }
    const chatModel = installed.find((m) => m.name === modelKey);
    if (!isChatCapable({ modelKey, capabilities: chatModel?.capabilities })) {
      return {
        ok: false,
        code: "MODEL_INCOMPATIBLE",
        message: `${modelKey} is an embedding model and cannot run chat/completion.`,
        httpStatus: 409,
      };
    }
  }

  const model = status.models.find(item => item.modelKey === modelKey);
  if (model && !(await isModelEnabledForTenant(params.tenantId, model))) {
    return { ok: false, code: "MODEL_DISABLED", message: "Model disabled for this workspace.", httpStatus: 403 };
  }
  const run = await enqueueOllamaInference({
    tenantId: params.tenantId,
    actorId: params.actorId,
    modelKey,
    prompt: params.prompt,
    purpose: params.purpose,
    options: params.options,
  });
  return { ok: true, runId: run.id, modelKey };
}

/** A synchronous gateway caller waits only for its own queued result. */
export async function requestWorkerCompletion(input: {
  tenantId?: string | null;
  modelKey?: string;
  prompt: string;
  systemPrompt?: string;
  temperature: number;
  maxTokens: number;
  purpose: "generation" | "test";
}) {
  let tenantId = input.tenantId;
  if (input.purpose === "test" && (!tenantId || tenantId === "platform")) {
    tenantId = (await prisma.tenant.findUnique({
      where: { slug: "platform" }, select: { id: true },
    }))?.id;
  }
  if (!tenantId || tenantId === "platform") throw new Error("Select a workspace with an Ollama worker.");
  const system = input.systemPrompt ?? "";
  const queued = await prepareOllamaRun({
    tenantId, actorId: null, modelKey: input.modelKey, purpose: input.purpose,
    prompt: system ? system + "\n\n" + input.prompt : input.prompt,
    options: { systemLength: system.length, temperature: input.temperature, maxTokens: input.maxTokens },
  });
  if (!queued.ok) throw new Error(queued.message);
  // Bounded wait for the local inference. Real qwen2.5:3b runs on the owner's
  // machine take ~30s (observed in production), so the old 25s deadline threw
  // away completed AI output and silently fell back to deterministic
  // extraction while the job kept running. 40s covers the observed latency
  // with margin and stays within the serverless request budget.
  const deadline = Date.now() + 40_000;
  while (Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 1000));
    const run = await prisma.localInferenceRun.findFirst({
      where: { id: queued.runId, tenantId, purpose: input.purpose },
      select: { status: true, response: true },
    });
    if (!run) throw new Error("Ollama run missing from this workspace.");
    if (run.status === "connected" && run.response?.trim()) {
      return { text: run.response.trim(), modelKey: queued.modelKey };
    }
    if (run.status !== "queued" && run.status !== "running") {
      throw new Error("Ollama worker did not return a usable response.");
    }
  }
  // The worker may still finish. Do not retry the prompt or call another provider.
  throw new Error("Timed out waiting for the local Ollama worker.");
}

export interface WorkerRunWaitResult {
  status: string;
  dimensions: number | null;
  sample: number[];
  error: string | null;
  latencyMs: number | null;
}

/** Poll one worker run until it is terminal (or the timeout elapses). */
export async function waitForOllamaRun(
  tenantId: string,
  runId: string,
  timeoutMs = 25_000
): Promise<WorkerRunWaitResult> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const run = await prisma.localInferenceRun.findFirst({
      where: { id: runId, tenantId },
      select: { status: true, response: true, error: true, latencyMs: true },
    });
    if (!run) {
      return { status: "failed", dimensions: null, sample: [], error: "Run not found", latencyMs: null };
    }
    if (["connected", "model_unavailable", "network_error", "failed"].includes(run.status)) {
      let dimensions: number | null = null;
      let sample: number[] = [];
      if (run.response) {
        try {
          const parsed = JSON.parse(run.response) as { dimensions?: number; vector?: number[] };
          dimensions = typeof parsed.dimensions === "number" ? parsed.dimensions : null;
          sample = Array.isArray(parsed.vector) ? parsed.vector.slice(0, 5) : [];
        } catch {
          /* chat text, not an embedding */
        }
      }
      return {
        status: run.status,
        dimensions,
        sample,
        error: run.error,
        latencyMs: run.latencyMs,
      };
    }
    if (Date.now() >= deadline) {
      return {
        status: "timeout",
        dimensions: null,
        sample: [],
        error: `The local worker did not answer within ${Math.round(timeoutMs / 1000)}s`,
        latencyMs: null,
      };
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

export interface WorkerEmbeddingTestResult {
  ok: boolean;
  status: string;
  dimensions: number | null;
  sample: number[];
  latencyMs: number | null;
  error: string | null;
}

/**
 * Verify real embedding generation through the local worker: queue an
 * embedding run, wait for it, and validate dimensions/sample from the stored
 * vector. Never reports success without a returned vector.
 */
export async function runWorkerEmbeddingTest(params: {
  tenantId: string;
  actorId: string | null;
  modelKey?: string | null;
  timeoutMs?: number;
}): Promise<WorkerEmbeddingTestResult> {
  const prepared = await prepareOllamaRun({
    tenantId: params.tenantId,
    actorId: params.actorId,
    modelKey: params.modelKey,
    prompt: "connectivity test",
    purpose: "embeddings",
  });
  if (!prepared.ok) {
    return {
      ok: false,
      status: "failed",
      dimensions: null,
      sample: [],
      latencyMs: null,
      error: prepared.message,
    };
  }
  const run = await waitForOllamaRun(params.tenantId, prepared.runId, params.timeoutMs ?? 25_000);
  const ok = run.status === "connected" && Boolean(run.dimensions);
  return {
    ok,
    status: run.status,
    dimensions: run.dimensions,
    sample: run.sample,
    latencyMs: run.latencyMs,
    error: ok ? null : run.error ?? "Embedding generation failed",
  };
}

export async function getOllamaRun(tenantId: string, runId: string, testsOnly = false) {
  const run = await prisma.localInferenceRun.findFirst({
    where: { id: runId, tenantId, purpose: testsOnly ? "test" : { not: "generation" } },
  });
  if (!run) return null;
  return {
    id: run.id,
    modelKey: run.modelKey,
    purpose: run.purpose,
    status: run.status,
    response: run.response,
    error: sanitizeOllamaError(run.error),
    latencyMs: run.latencyMs,
    createdAt: run.createdAt.toISOString(),
    finishedAt: run.finishedAt?.toISOString() ?? null,
    terminal: ["connected", "model_unavailable", "network_error", "failed"].includes(run.status),
  };
}
