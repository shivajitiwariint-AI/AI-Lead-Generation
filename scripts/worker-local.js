/**
 * Local worker (Ollama bridge + optional queue drain).
 *
 * The deployed app never connects to the owner's localhost. This trusted
 * process runs on the owner's Windows machine and:
 *   1. heartbeats into TiDB (LocalWorker) with the installed Ollama models,
 *   2. claims only its own tenant's queued jobs (outbound DB connection),
 *   3. calls Ollama at http://127.0.0.1:11434 (never exposed publicly),
 *   4. writes validated results back to the cloud database.
 *
 * Usage:
 *   node scripts/worker-local.js                 # loop: heartbeat + process jobs
 *   node scripts/worker-local.js --once          # one heartbeat + drain, then exit
 *   node scripts/worker-local.js --sync          # heartbeat + force model sync, then exit
 *   node scripts/worker-local.js --list-tenants  # print workspace ids/slugs (no secrets)
 *
 * Env (from process env, .env and .worker.env):
 *   WORKER_TENANT_ID or WORKER_TENANT_SLUG   required for the Ollama bridge
 *   OLLAMA_BASE_URL      default http://127.0.0.1:11434 (loopback only)
 *   WORKER_ID            default "<hostname>-<pid>"
 *   WORKER_INTERVAL_MS   default 5000
 *   WORKER_URL + CRON_SECRET   optional: also drain the app queue via cron
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const SYNC_JOB = "ollama.sync_models";
const INFERENCE_JOB = "ollama.inference";
const OVERTURE_JOB = "overture.places";
const WEBSITE_JOB = "website.lighthouse";
const WEBSITE_SCRIPT = path.join(__dirname, "lighthouse_probe.mjs");
const OVERTURE_SCRIPT = path.join(__dirname, "overture_places.py");
const OVERTURE_DEFAULT_TIMEOUT_MS = 90_000;
const JOB_LEASE_MS = 210_000; // Covers the 180s Ollama timeout plus tag and database reads.
const PID_FILE = path.join(__dirname, "..", ".worker.pid");

function writePidFile() {
  try {
    fs.writeFileSync(PID_FILE, String(process.pid));
  } catch {}
}

function removePidFile() {
  try {
    if (!fs.existsSync(PID_FILE)) return;
    if (String(fs.readFileSync(PID_FILE, "utf8")).trim() === String(process.pid)) {
      fs.unlinkSync(PID_FILE);
    }
  } catch {}
}

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const key = m[1];
    if (process.env[key] !== undefined) continue;
    process.env[key] = m[2].replace(/^"|"$/g, "");
  }
}

function log(...args) {
  console.log(`[${new Date().toISOString()}]`, ...args);
}

function ollamaBaseUrl() {
  const raw = (process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434").trim();
  const url = new URL(raw);
  if (!LOOPBACK_HOSTS.has(url.hostname)) {
    throw new Error(
      `OLLAMA_BASE_URL must be loopback (127.0.0.1/localhost) - refusing ${url.hostname}. Port 11434 must never be exposed.`
    );
  }
  return raw.replace(/\/$/, "");
}

async function fetchJson(url, init = {}, timeoutMs = 10_000) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { ok: res.ok, status: res.status, json, text };
}

async function getTags() {
  try {
    const res = await fetchJson(`${ollamaBaseUrl()}/api/tags`, {}, 5_000);
    if (!res.ok) {
      return { reachable: false, models: [], error: `Ollama HTTP ${res.status}` };
    }
    const models = Array.isArray(res.json?.models)
      ? res.json.models.map((m) => ({
          name: String(m?.name ?? m?.model ?? ""),
          size: typeof m?.size === "number" ? m.size : null,
          modifiedAt: m?.modified_at ? String(m.modified_at) : null,
          family: m?.details?.family ? String(m.details.family) : null,
          parameterSize: m?.details?.parameter_size ? String(m.details.parameter_size) : null,
          capabilities: Array.isArray(m?.capabilities) ? m.capabilities.map(String) : [],
        })).filter((m) => m.name)
      : [];
    return { reachable: true, models, error: null };
  } catch (err) {
    return { reachable: false, models: [], error: String(err?.message ?? err).slice(0, 300) };
  }
}

async function main() {
  loadEnvFile(path.join(__dirname, "..", ".env"));
  loadEnvFile(path.join(__dirname, "..", ".worker.env"));
  const { PrismaClient } = require("@prisma/client");
  const prisma = new PrismaClient();

  const args = new Set(process.argv.slice(2));
  if (args.has("--help") || args.has("-h")) {
    console.log("Usage: node scripts/worker-local.js [--once|--sync|--list-tenants]");
    await prisma.$disconnect();
    return;
  }

  if (args.has("--list-tenants")) {
    const tenants = await prisma.tenant.findMany({
      where: { slug: { not: "platform" } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, slug: true },
    });
    for (const tenant of tenants) console.log(`${tenant.id}  ${tenant.slug}  (${tenant.name})`);
    await prisma.$disconnect();
    return;
  }

  let tenantId = (process.env.WORKER_TENANT_ID || "").trim();
  const tenantSlug = (process.env.WORKER_TENANT_SLUG || "").trim();
  if (!tenantId && tenantSlug) {
    const tenant = await prisma.tenant.findUnique({
      where: { slug: tenantSlug },
      select: { id: true },
    });
    if (!tenant) throw new Error(`No workspace with slug "${tenantSlug}"`);
    tenantId = tenant.id;
  }
  const workerId = (process.env.WORKER_ID || `${os.hostname()}-${process.pid}`).slice(0, 100);
  const intervalMs = Math.max(1000, Number.parseInt(process.env.WORKER_INTERVAL_MS || "5000", 10) || 5000);
  const baseUrl = ollamaBaseUrl();
  const cronUrl = (process.env.WORKER_URL || "").trim();
  const cronSecret = (process.env.CRON_SECRET || "").trim();

  const cliOnce = args.has("--once");
  const cliSync = args.has("--sync");
  const cliStatus = args.has("--status");
  if (!tenantId && !cliOnce && !cliSync && !cronUrl) {
    throw new Error(
      "Set WORKER_TENANT_ID or WORKER_TENANT_SLUG (in .worker.env) to run the Ollama bridge, or WORKER_URL for cron draining. Use --list-tenants to find the id."
    );
  }

  let stopping = false;
  const stop = async () => {
    stopping = true;
    if (tenantId) {
      await prisma.localWorker
        .updateMany({ where: { workerId }, data: { status: "offline" } })
        .catch(() => {});
    }
    removePidFile();
    await prisma.$disconnect().catch(() => {});
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  process.on("exit", removePidFile);

  /** Super Admin Start/Stop control (enforced by the supervisor too). */
  const desiredState = async () => {
    if (!tenantId) return "running";
    const row = await prisma.localWorkerControl.findUnique({
      where: { tenantId },
      select: { desiredState: true },
    });
    return row?.desiredState === "stopped" ? "stopped" : "running";
  };

  const heartbeat = async (error = null) => {
    if (!tenantId) return;
    const tags = await getTags();
    const now = new Date();
    await prisma.localWorker.upsert({
      where: { workerId },
      create: {
        workerId,
        tenantId,
        status: "online",
        ollamaBaseUrl: baseUrl,
        ollamaReachable: tags.reachable,
        installedModels: tags.models,
        lastHeartbeatAt: now,
        lastError: tags.error ?? error,
      },
      update: {
        tenantId,
        status: "online",
        ollamaBaseUrl: baseUrl,
        ollamaReachable: tags.reachable,
        installedModels: tags.models,
        lastHeartbeatAt: now,
        lastError: tags.error ?? error,
      },
    });
    return tags;
  };

  const syncModels = async (tags) => {
    const provider = await prisma.aIProvider.findUnique({
      where: { providerKey: "ollama" },
      select: { id: true, enabled: true },
    });
    if (!provider) throw new Error("Ollama provider row does not exist");
    if (!tags.reachable) throw new Error(tags.error || "Ollama is unreachable");
    const installedNames = new Set(tags.models.map((m) => m.name));
    const dbModels = await prisma.aIModel.findMany({
      where: { providerId: provider.id },
      select: { id: true, modelKey: true, availability: true },
    });

    let available = 0;
    let unavailable = 0;
    let registered = 0;
    for (const model of dbModels) {
      const isInstalled = installedNames.has(model.modelKey);
      await prisma.aIModel.update({
        where: { id: model.id },
        data: isInstalled
          ? { availability: "available", availabilityReason: null, lastSeenAt: new Date() }
          : {
              availability: "unavailable",
              availabilityReason: "Not installed on the local Ollama worker",
            },
      });
      if (isInstalled) available++;
      else unavailable++;
    }
    for (const model of tags.models) {
      if (dbModels.some((row) => row.modelKey === model.name)) continue;
      await prisma.aIModel.create({
        data: {
          providerId: provider.id,
          modelKey: model.name,
          displayName: model.name,
          capabilities: model.capabilities,
          enabled: true,
          availability: "available",
          lastSeenAt: new Date(),
        },
      });
      registered++;
    }
    return { available, unavailable, registered, installed: tags.models.map((m) => m.name) };
  };

  const runInference = async (job) => {
    const payload = job.payload || {};
    const runId = String(payload.runId || "");
    if (!runId) throw new Error("Job payload has no runId");
    // Tenant authorization: the run must belong to this job's workspace.
    const run = await prisma.localInferenceRun.findFirst({ where: { id: runId, tenantId: job.tenantId } });
    if (!run) throw new Error("Inference run not found for this workspace");
    if (["connected", "model_unavailable", "network_error", "failed"].includes(run.status)) {
      return { skipped: true, status: run.status };
    }

    await prisma.localInferenceRun.update({
      where: { id: run.id },
      data: { status: "running", workerId: (await workerRowId()) },
    });

    const tags = await getTags();
    const installed = tags.models.some((m) => m.name === run.modelKey);
    if (!tags.reachable || !installed) {
      const status = tags.reachable ? "model_unavailable" : "network_error";
      const error = tags.reachable
        ? `Model ${run.modelKey} is not installed on this worker`
        : tags.error || "Ollama is unreachable";
      await prisma.localInferenceRun.update({
        where: { id: run.id },
        data: { status, error, finishedAt: new Date() },
      });
      return { status, error };
    }

    const started = Date.now();
    if (run.purpose === "embeddings") {
      try {
        const res = await fetchJson(
          `${baseUrl}/api/embed`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              model: run.modelKey,
              input: run.prompt || "connectivity test",
            }),
          },
          180_000
        );
        const latencyMs = Date.now() - started;
        if (!res.ok) {
          const error = String(res.json?.error || res.text || `HTTP ${res.status}`).slice(0, 500);
          const status = res.status === 404 ? "model_unavailable" : "failed";
          await prisma.localInferenceRun.update({
            where: { id: run.id },
            data: { status, error, latencyMs, finishedAt: new Date() },
          });
          return { status, error };
        }
        const vector = Array.isArray(res.json?.embeddings?.[0]) ? res.json.embeddings[0] : null;
        const valid = Boolean(
          vector &&
            vector.length > 0 &&
            vector.every((value) => typeof value === "number" && Number.isFinite(value))
        );
        if (!valid) {
          await prisma.localInferenceRun.update({
            where: { id: run.id },
            data: {
              status: "failed",
              error: "Ollama returned an invalid embedding vector",
              latencyMs,
              finishedAt: new Date(),
            },
          });
          return { status: "failed", error: "invalid embedding" };
        }
        // Store model + dimensions with the vector so vectors from different
        // models/dimensions can never be mistaken for the same space.
        const stored = JSON.stringify({
          model: run.modelKey,
          dimensions: vector.length,
          vector,
        });
        await prisma.localInferenceRun.update({
          where: { id: run.id },
          data: {
            status: "connected",
            response: stored.slice(0, 60_000),
            latencyMs,
            finishedAt: new Date(),
          },
        });
        return { status: "connected", latencyMs, dimensions: vector.length };
      } catch (err) {
        const latencyMs = Date.now() - started;
        const error = String(err?.message ?? err).slice(0, 500);
        await prisma.localInferenceRun.update({
          where: { id: run.id },
          data: { status: "network_error", error, latencyMs, finishedAt: new Date() },
        });
        return { status: "network_error", error };
      }
    }
    try {
      const prompt = run.prompt || "Reply with exactly: OK";
      const split = run.purpose === "generation" ? payload.systemLength : 0;
      const messages = Number.isInteger(split) && split > 0 && split + 2 <= prompt.length
        ? [{ role: "system", content: prompt.slice(0, split) }, { role: "user", content: prompt.slice(split + 2) }]
        : [{ role: "user", content: prompt }];
      const options = run.purpose === "generation"
        ? {
            temperature: Number.isFinite(payload.temperature) ? Math.max(0, Math.min(2, payload.temperature)) : 0.4,
            num_predict: Math.max(1, Math.min(4096, Math.floor(Number(payload.maxTokens) || 1500))),
          }
        : { temperature: 0, num_predict: run.purpose === "test" ? 64 : 1500 };
      const res = await fetchJson(
        `${baseUrl}/api/chat`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            model: run.modelKey,
            messages,
            stream: false,
            options,
          }),
        },
        180_000
      );
      const latencyMs = Date.now() - started;
      if (!res.ok) {
        const error = String(res.json?.error || res.text || `HTTP ${res.status}`).slice(0, 500);
        const status = res.status === 404 ? "model_unavailable" : "failed";
        await prisma.localInferenceRun.update({
          where: { id: run.id },
          data: { status, error, latencyMs, finishedAt: new Date() },
        });
        return { status, error };
      }
      const content = String(res.json?.message?.content ?? "").trim();
      if (!content) {
        await prisma.localInferenceRun.update({
          where: { id: run.id },
          data: { status: "failed", error: "Ollama returned an empty response", latencyMs, finishedAt: new Date() },
        });
        return { status: "failed", error: "empty response" };
      }
      await prisma.localInferenceRun.update({
        where: { id: run.id },
        data: { status: "connected", response: content.slice(0, 20_000), latencyMs, finishedAt: new Date() },
      });
      return { status: "connected", latencyMs };
    } catch (err) {
      const latencyMs = Date.now() - started;
      const error = String(err?.message ?? err).slice(0, 500);
      await prisma.localInferenceRun.update({
        where: { id: run.id },
        data: { status: "network_error", error, latencyMs, finishedAt: new Date() },
      });
      return { status: "network_error", error };
    }
  };

  let cachedWorkerRowId = null;
  const workerRowId = async () => {
    if (cachedWorkerRowId) return cachedWorkerRowId;
    const row = await prisma.localWorker.findUnique({ where: { workerId }, select: { id: true } });
    cachedWorkerRowId = row?.id ?? null;
    return cachedWorkerRowId;
  };

  const overtureInput = (payload) => {
    const box = payload?.bbox;
    const finite = (value) => typeof value === "number" && Number.isFinite(value);
    if (!box || ![box.minLon, box.minLat, box.maxLon, box.maxLat].every(finite)) {
      throw new Error("Overture payload needs a numeric bbox (minLon, minLat, maxLon, maxLat)");
    }
    const maxResults = Number(payload.maxResults ?? 20);
    if (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > 20) {
      throw new Error("maxResults must be an integer between 1 and 20");
    }
    const timeoutMs = Number(payload.timeoutMs ?? OVERTURE_DEFAULT_TIMEOUT_MS);
    if (!Number.isInteger(timeoutMs) || timeoutMs < 5000 || timeoutMs > 120000) {
      throw new Error("timeoutMs must be between 5000 and 120000");
    }
    return {
      bbox: { minLon: box.minLon, minLat: box.minLat, maxLon: box.maxLon, maxLat: box.maxLat },
      country: String(payload.country ?? "").toUpperCase().slice(0, 2),
      locality: String(payload.locality ?? "").slice(0, 100),
      categories: Array.isArray(payload.categories) ? payload.categories.map(String).slice(0, 10) : [],
      maxResults,
      release: String(payload.release ?? "2026-11-18.0"),
      timeoutMs,
    };
  };

  // Organization-level only: no personal email addresses or phone numbers.
  const overtureRecords = (records, maxResults) =>
    (Array.isArray(records) ? records : []).slice(0, maxResults).map((record) => ({
      sourceRecordId: String(record?.sourceRecordId ?? "").slice(0, 64),
      name: String(record?.name ?? "").slice(0, 200),
      category: record?.category ? String(record.category).slice(0, 80) : null,
      website:
        typeof record?.website === "string" && /^https?:\/\//i.test(record.website)
          ? record.website.slice(0, 300)
          : null,
      country: record?.country ? String(record.country).slice(0, 2) : null,
      locality: record?.locality ? String(record.locality).slice(0, 100) : null,
      region: record?.region ? String(record.region).slice(0, 100) : null,
      coordinates: record?.coordinates ?? null,
      confidence: typeof record?.confidence === "number" ? record.confidence : null,
      provenance: record?.provenance ?? null,
      datasetRelease: String(record?.datasetRelease ?? "").slice(0, 30),
      attribution: String(record?.attribution ?? "").slice(0, 300),
    }));

  const runOverture = async (job, shouldStop = () => false) => {
    const request = overtureInput(job.payload || {});
    const startedAt = new Date();
    const output = await new Promise((resolve, reject) => {
      // Spawn without a shell: arguments are fixed and the request travels on stdin.
      const child = spawn(process.env.WORKER_PYTHON || "python", [OVERTURE_SCRIPT], {
        cwd: path.join(__dirname, ".."),
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
      });
      let stdout = "";
      let stderr = "";
      let settled = false;
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearInterval(watcher);
        if (error) reject(error);
        else resolve(value);
      };
      const timer = setTimeout(() => {
        child.kill();
        finish(new Error(`Overture query timed out after ${request.timeoutMs}ms`));
      }, request.timeoutMs);
      // Cancellation + heartbeat: the API may cancel a running job in the DB;
      // poll the row, kill DuckDB when cancelled, and renew the lease while
      // the bounded query runs.
      let checking = false;
      const watcher = setInterval(async () => {
        if (settled || checking) return;
        checking = true;
        try {
          if (shouldStop()) {
            child.kill();
            finish(new Error("Overture job cancelled"));
            return;
          }
          const fresh = await prisma.automationJob.findFirst({
            where: { id: job.id, tenantId: job.tenantId },
            select: { status: true },
          });
          if (!fresh || fresh.status !== "running") {
            child.kill();
            finish(new Error("Overture job cancelled"));
            return;
          }
          await prisma.automationJob.updateMany({
            where: { id: job.id, status: "running" },
            data: {
              heartbeatAt: new Date(),
              leaseExpiresAt: new Date(Date.now() + JOB_LEASE_MS),
            },
          });
        } catch {
          // A transient DB read must not abort a bounded query; the job
          // timeout still bounds execution.
        } finally {
          checking = false;
        }
      }, 1000);
      child.stdout.on("data", (chunk) => {
        if (stdout.length < 4_000_000) stdout += chunk;
      });
      child.stderr.on("data", (chunk) => {
        if (stderr.length < 20_000) stderr += chunk;
      });
      child.on("error", (error) => finish(error));
      child.on("close", (code) => {
        if (code !== 0) return finish(new Error(`Overture connector exited ${code}: ${stderr.slice(0, 300)}`));
        let parsed;
        try {
          parsed = JSON.parse(stdout);
        } catch {
          return finish(new Error("Overture connector returned invalid JSON"));
        }
        if (!parsed?.ok) {
          return finish(
            new Error(`${parsed?.error?.code ?? "OVERTURE_FAILED"}: ${parsed?.error?.message ?? "unknown error"}`)
          );
        }
        finish(null, {
          request,
          records: overtureRecords(parsed.records, request.maxResults),
          meta: parsed.meta ?? {},
          startedAt,
        });
      });
      child.stdin.end(JSON.stringify(request));
    });
    const run = await prisma.researchRun.create({
      data: {
        tenantId: job.tenantId,
        discoveryType: "overture_places",
        status: "completed",
        query: `Overture places ${request.locality || request.country || "bounded bbox"}`.slice(0, 500),
        startedAt: output.startedAt,
        completedAt: new Date(),
        foundCount: output.records.length,
        createdCount: 0,
        criteria: {
          source: "overture_maps",
          request: output.request,
          meta: output.meta,
          jobId: job.id,
          attribution: "Overture Maps Foundation - Places",
        },
        results: output.records,
      },
      select: { id: true },
    });
    return { status: "completed", runId: run.id, count: output.records.length };
  };

  const sanitizeWebsiteResult = (result) => {
    const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
    const scores = result?.scores ?? {};
    const metrics = result?.metrics ?? {};
    return {
      url: String(result?.url ?? "").slice(0, 500),
      finalUrl: String(result?.finalUrl ?? "").slice(0, 500),
      available: result?.available === true,
      https: result?.https === true,
      fetchedAt: String(result?.fetchedAt ?? "").slice(0, 40) || null,
      formFactor: String(result?.formFactor ?? "mobile").slice(0, 20),
      scores: {
        performance: num(scores.performance),
        accessibility: num(scores.accessibility),
        bestPractices: num(scores.bestPractices),
        seo: num(scores.seo),
      },
      metrics: {
        lcpMs: num(metrics.lcpMs),
        tbtMs: num(metrics.tbtMs),
        clsMilli: num(metrics.clsMilli),
        ttfbMs: num(metrics.ttfbMs),
      },
      audits: (Array.isArray(result?.audits) ? result.audits : []).slice(0, 20).map((a) => ({
        id: String(a?.id ?? "").slice(0, 60),
        title: String(a?.title ?? "").slice(0, 120),
        score: num(a?.score),
        displayValue: a?.displayValue ? String(a.displayValue).slice(0, 120) : null,
      })),
      error: result?.error ? String(result.error).slice(0, 300) : null,
      durationMs: num(result?.durationMs),
      observation: String(result?.observation ?? "Website observation only - not a confirmed buying requirement.").slice(0, 300),
    };
  };

  // Local Lighthouse website intelligence (M03). The probe script revalidates
  // the URL and DNS before launching headless Chrome; results are factual
  // website observations, never buying intent.
  const runWebsite = async (job, shouldStop = () => false) => {
    const url = String(job.payload?.url ?? "");
    if (!/^https:\/\//i.test(url) || url.length > 500) {
      throw new Error("website.lighthouse payload needs a public HTTPS url");
    }
    const timeoutMs = Number.isInteger(Number(job.payload?.timeoutMs)) && Number(job.payload.timeoutMs) >= 5000 && Number(job.payload.timeoutMs) <= 120000
      ? Number(job.payload.timeoutMs)
      : 90000;
    const startedAt = new Date();
    const output = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [WEBSITE_SCRIPT], {
        cwd: path.join(__dirname, ".."),
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
      });
      let stdout = "";
      let stderr = "";
      let settled = false;
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearInterval(watcher);
        if (error) reject(error);
        else resolve(value);
      };
      const timer = setTimeout(() => {
        child.kill();
        finish(new Error(`Website analysis timed out after ${timeoutMs}ms`));
      }, timeoutMs + 20000);
      let checking = false;
      const watcher = setInterval(async () => {
        if (settled || checking) return;
        checking = true;
        try {
          if (shouldStop()) {
            child.kill();
            finish(new Error("Website job cancelled"));
            return;
          }
          const fresh = await prisma.automationJob.findFirst({
            where: { id: job.id, tenantId: job.tenantId },
            select: { status: true },
          });
          if (!fresh || fresh.status !== "running") {
            child.kill();
            finish(new Error("Website job cancelled"));
            return;
          }
          await prisma.automationJob.updateMany({
            where: { id: job.id, status: "running" },
            data: {
              heartbeatAt: new Date(),
              leaseExpiresAt: new Date(Date.now() + JOB_LEASE_MS),
            },
          });
        } catch {
          // Transient DB read: job timeout still bounds execution.
        } finally {
          checking = false;
        }
      }, 1000);
      child.stdout.on("data", (chunk) => {
        if (stdout.length < 2_000_000) stdout += chunk;
      });
      child.stderr.on("data", (chunk) => {
        if (stderr.length < 20_000) stderr += chunk;
      });
      child.on("error", (error) => finish(error));
      child.on("close", (code) => {
        if (code !== 0) return finish(new Error(`Lighthouse probe exited ${code}: ${stderr.slice(0, 300)}`));
        let parsed;
        try {
          parsed = JSON.parse(stdout);
        } catch {
          return finish(new Error("Lighthouse probe returned invalid JSON"));
        }
        if (!parsed?.ok) {
          return finish(
            new Error(`${parsed?.error?.code ?? "WEBSITE_FAILED"}: ${parsed?.error?.message ?? "unknown error"}`)
          );
        }
        finish(null, { result: sanitizeWebsiteResult(parsed.result), startedAt });
      });
      child.stdin.end(JSON.stringify({ url, timeoutMs }));
    });
    const run = await prisma.researchRun.create({
      data: {
        tenantId: job.tenantId,
        discoveryType: "website_lighthouse",
        status: "completed",
        query: `Website analysis ${url}`.slice(0, 500),
        startedAt: output.startedAt,
        completedAt: new Date(),
        foundCount: 1,
        createdCount: 0,
        criteria: {
          source: "lighthouse_local",
          jobId: job.id,
          request: { url, timeoutMs },
          result: output.result,
          attribution: "Local Lighthouse (Chrome) - website observations only",
        },
        results: [output.result],
      },
      select: { id: true },
    });
    return { status: "completed", runId: run.id, count: 1 };
  };

  const processJobs = async (limit = 5) => {
    if (!tenantId) return 0;
    let processed = 0;
    for (let i = 0; i < limit; i++) {
      const job = await prisma.automationJob.findFirst({
        where: {
          tenantId,
          status: "pending",
          jobType: { in: [SYNC_JOB, INFERENCE_JOB, OVERTURE_JOB, WEBSITE_JOB] },
          runAt: { lte: new Date() },
        },
        orderBy: { runAt: "asc" },
      });
      if (!job) break;

      const claimed = await prisma.automationJob.updateMany({
        where: { id: job.id, tenantId, status: "pending" },
        data: {
          status: "running",
          attempts: { increment: 1 },
          startedAt: new Date(),
          heartbeatAt: new Date(),
          leaseExpiresAt: new Date(Date.now() + JOB_LEASE_MS),
        },
      });
      if (claimed.count === 0) continue;

      // Keep the LocalWorker heartbeat fresh during long-running jobs
      // (Overture up to 120s, inference up to ~180s): without this the app
      // would report the worker offline mid-job once the 90s freshness
      // window lapses, even though it is actively working.
      const workerBeat = tenantId
        ? setInterval(() => { heartbeat().catch(() => {}); }, 30000)
        : null;
      workerBeat?.unref?.();

      try {
        let outcome;
        if (job.jobType === SYNC_JOB) {
          const tags = await heartbeat();
          outcome = await syncModels(tags);
        } else if (job.jobType === OVERTURE_JOB || job.jobType === WEBSITE_JOB) {
          const expiresAt = job.payload?.expiresAt;
          if (typeof expiresAt === "string" && Date.parse(expiresAt) < Date.now()) {
            await prisma.automationJob.updateMany({
              where: { id: job.id, status: "running" },
              data: {
                status: "cancelled",
                error: "Job expired before execution",
                finishedAt: new Date(),
                leaseExpiresAt: null,
              },
            });
            log(`job ${job.jobType} expired before execution`);
            continue;
          }
          outcome = job.jobType === OVERTURE_JOB
            ? await runOverture(job, () => stopping)
            : await runWebsite(job, () => stopping);
        } else {
          outcome = await runInference(job);
        }
        // Conditional on still-running: a user cancellation during execution
        // must never be overwritten back to completed/failed.
        const done = await prisma.automationJob.updateMany({
          where: { id: job.id, status: "running" },
          data: {
            status: "completed",
            finishedAt: new Date(),
            leaseExpiresAt: null,
            error: null,
          },
        });
        if (done.count === 0) {
          log(`job ${job.jobType} was cancelled during execution; completion discarded`);
        } else {
          log(`job ${job.jobType} completed`, outcome.status || "synced");
        }
      } catch (err) {
        const message = String(err?.message ?? err).slice(0, 500);
        const attempts = job.attempts + 1;
        const retry = attempts < job.maxAttempts;
        const fresh = await prisma.automationJob.findUnique({
          where: { id: job.id },
          select: { status: true },
        });
        if (fresh?.status === "cancelled") {
          log(`job ${job.jobType} cancelled during execution; failure discarded`);
        } else {
          await prisma.automationJob.updateMany({
            where: { id: job.id, status: "running" },
            data: {
              status: retry ? "pending" : "failed",
              runAt: new Date(Date.now() + 15_000),
              leaseExpiresAt: null,
              error: message,
              ...(!retry ? { finishedAt: new Date() } : {}),
            },
          });
          log(`job ${job.jobType} ${retry ? "will retry" : "failed"}: ${message}`);
        }
      } finally {
        if (workerBeat) clearInterval(workerBeat);
      }
      processed++;
    }
    return processed;
  };

  const cronTick = async () => {
    if (!cronUrl || !cronSecret) return;
    try {
      const res = await fetch(`${cronUrl.replace(/\/$/, "")}/api/cron/dispatch-due-jobs`, {
        method: "GET",
        headers: { authorization: `Bearer ${cronSecret}` },
        signal: AbortSignal.timeout(120_000),
      });
      log(`cron ${res.status}`);
    } catch (err) {
      log(`cron failed: ${err.message}`);
    }
  };

  log(`worker ${workerId} tenant=${tenantId || "(none)"} ollama=${baseUrl}`);

  if (cliStatus) {
    if (!tenantId) throw new Error("--status needs WORKER_TENANT_ID or WORKER_TENANT_SLUG");
    const worker = await prisma.localWorker.findFirst({
      where: { tenantId },
      orderBy: { lastHeartbeatAt: "desc" },
    });
    const runs = await prisma.localInferenceRun.findMany({
      where: { tenantId },
      orderBy: { createdAt: "desc" },
      take: 5,
    });
    const ollamaProvider = await prisma.aIProvider.findUnique({
      where: { providerKey: "ollama" },
      select: { id: true },
    });
    const models = ollamaProvider
      ? await prisma.aIModel.findMany({
          where: { providerId: ollamaProvider.id },
          select: { modelKey: true, availability: true },
          orderBy: { modelKey: "asc" },
        })
      : [];
    console.log(
      worker
        ? `worker ${worker.workerId} status=${worker.status} reachable=${worker.ollamaReachable} heartbeat=${worker.lastHeartbeatAt?.toISOString() ?? "never"}`
        : "worker: not registered yet"
    );
    console.log(
      worker
        ? `installed: ${(worker.installedModels || []).map((m) => m.name).join(", ") || "(none)"}`
        : ""
    );
    console.log(
      `models: ${models.map((m) => `${m.modelKey}=${m.availability}`).join(", ") || "(none)"}`
    );
    for (const run of runs) {
      console.log(
        `run ${run.createdAt.toISOString()} ${run.modelKey} ${run.status}${run.latencyMs !== null ? ` ${run.latencyMs}ms` : ""}${run.response ? ` -> ${run.response.slice(0, 60)}` : ""}${run.error ? ` error=${run.error.slice(0, 120)}` : ""}`
      );
    }
    await prisma.$disconnect();
    return;
  }

  if (cliSync || cliOnce) {
    if (tenantId) {
      const tags = await heartbeat();
      if (cliSync) {
        const summary = await syncModels(tags);
        log("model sync:", JSON.stringify(summary));
      }
    }
    await processJobs(cliOnce ? 20 : 5);
    if (tenantId) {
      await prisma.localWorker.updateMany({ where: { workerId }, data: { status: "offline" } });
    }
    await prisma.$disconnect();
    return;
  }

  writePidFile();
  let knownInventory = null;
  if (tenantId) {
    const existingWorker = await prisma.localWorker.findUnique({
      where: { workerId },
      select: { installedModels: true },
    });
    if (Array.isArray(existingWorker?.installedModels)) {
      knownInventory = existingWorker.installedModels
        .map((m) => m.name)
        .sort()
        .join("|");
    }
  }

  // Continuous heartbeat: loop ticks can block for a long time (long jobs,
  // slow cron fetch), which previously let the LocalWorker heartbeat lapse
  // past the 90s freshness window and flip the UI to offline mid-work.
  // Renew independently every 30s for the whole process lifetime.
  if (tenantId) {
    const hbTimer = setInterval(() => { heartbeat().catch(() => {}); }, 30000);
    hbTimer.unref?.();
  }

  while (!stopping) {
    try {
      if (tenantId && (await desiredState()) === "stopped") {
        log("desired state is stopped - exiting");
        await prisma.localWorker
          .updateMany({ where: { workerId }, data: { status: "offline" } })
          .catch(() => {});
        removePidFile();
        await prisma.$disconnect();
        return;
      }
      if (tenantId) {
        const tags = await heartbeat();
        const inventory = tags.models.map((m) => m.name).sort().join("|");
        if (knownInventory !== null && inventory !== knownInventory) {
          log("model inventory changed - syncing availability");
          await syncModels(tags);
        }
        knownInventory = inventory;
        await processJobs(5);
      }
      await cronTick();
    } catch (err) {
      log(`tick failed: ${err.message}`);
      if (tenantId) await heartbeat(String(err.message).slice(0, 300)).catch(() => {});
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

main().catch((err) => {
  console.error("[worker-local] FAILED:", err.message);
  process.exit(1);
});
