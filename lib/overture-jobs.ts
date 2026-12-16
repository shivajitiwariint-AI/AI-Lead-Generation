import { createHash } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getTenantPlanLimits, withTenantCapacityLock } from "@/lib/plan-limits";
import { WORKER_ONLINE_WINDOW_MS, pickOnlineWorker } from "@/lib/ollama-worker";

/**
 * Tenant-authorized overture.places job API helpers (Task 2).
 *
 * The application only ENQUEUES an AutomationJob here; the DuckDB query runs
 * on the owner's local worker (scripts/worker-local.js), never in an HTTP
 * request and never on a cloud worker. Tenant identity always comes from the
 * authenticated server-side context in the route handler.
 */

export const OVERTURE_PLACES_JOB = "overture.places";
export const OVERTURE_DEFAULT_RELEASE = "2026-11-18.0";
export const OVERTURE_DEFAULT_TIMEOUT_MS = 90_000;
export const OVERTURE_JOB_EXPIRES_MS = 30 * 60 * 1000;
export const OVERTURE_MAX_ATTEMPTS = 2;
export const OVERTURE_ATTRIBUTION = "Overture Maps Foundation - Places";
export const OVERTURE_MAX_SPAN_DEGREES = 2;

const SAFE_CATEGORY = /^[a-z0-9_ &/-]{1,80}$/;

export const overtureJobInputSchema = z
  .object({
    bbox: z
      .object({
        minLon: z.number().finite(),
        minLat: z.number().finite(),
        maxLon: z.number().finite(),
        maxLat: z.number().finite(),
      })
      .strict(),
    country: z
      .string()
      .trim()
      .transform((value) => value.toUpperCase())
      .refine((value) => value === "" || /^[A-Z]{2}$/.test(value), {
        message: "country must be a two-letter ISO code",
      })
      .default(""),
    locality: z.string().trim().max(100).default(""),
    categories: z
      .array(z.string().trim().regex(SAFE_CATEGORY, "categories must be safe lowercase labels"))
      .max(10)
      .default([]),
    maxResults: z.number().int().min(1).max(20).default(20),
    release: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}\.\d+$/, "release must look like YYYY-MM-DD.N")
      .default(OVERTURE_DEFAULT_RELEASE),
    timeoutMs: z
      .number()
      .int()
      .min(5000)
      .max(120000)
      .default(OVERTURE_DEFAULT_TIMEOUT_MS),
    icpIds: z.array(z.string().trim().min(1).max(36)).max(5).default([]),
    /** Explicit open-data authorization, mirroring the saved-feed pattern. */
    authorized: z.literal(true),
    idempotencyKey: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9._-]{8,128}$/)
      .optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const { minLon, minLat, maxLon, maxLat } = value.bbox;
    if (!(-180 <= minLon && minLon < maxLon && maxLon <= 180)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["bbox"], message: "bbox longitude must be ordered within world bounds" });
    }
    if (!(-90 <= minLat && minLat < maxLat && maxLat <= 90)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["bbox"], message: "bbox latitude must be ordered within world bounds" });
    }
    if (maxLon - minLon > OVERTURE_MAX_SPAN_DEGREES || maxLat - minLat > OVERTURE_MAX_SPAN_DEGREES) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["bbox"],
        message: `bbox span must not exceed ${OVERTURE_MAX_SPAN_DEGREES} degrees`,
      });
    }
  });

export type OvertureJobInput = z.infer<typeof overtureJobInputSchema>;

/** Stable identity of one logical Overture request (for duplicate protection). */
export function overtureFingerprint(input: OvertureJobInput): string {
  const stable = {
    bbox: input.bbox,
    country: input.country,
    locality: input.locality,
    categories: [...input.categories].sort(),
    maxResults: input.maxResults,
    release: input.release,
    icpIds: Array.from(new Set(input.icpIds)).sort(),
  };
  return createHash("sha256").update(JSON.stringify(stable)).digest("hex").slice(0, 32);
}

export class OvertureQuotaError extends Error {
  code = "QUOTA_EXCEEDED";
  status = 429;
  constructor(message: string) {
    super(message);
  }
}

export class OvertureIcpNotApprovedError extends Error {
  code = "ICP_NOT_APPROVED";
  status = 403;
  constructor() {
    super("Only approved ICP profiles belonging to this workspace can be used.");
  }
}

export class OvertureIdempotencyConflictError extends Error {
  code = "IDEMPOTENCY_CONFLICT";
  status = 409;
  constructor() {
    super("This Idempotency-Key was already used with different request parameters.");
  }
}

type JobLike = {
  status: string;
  error?: string | null;
  payload?: unknown;
};

function payloadExpiresAt(payload: unknown): number | null {
  const raw = (payload as { expiresAt?: unknown } | null)?.expiresAt;
  if (typeof raw !== "string") return null;
  const t = Date.parse(raw);
  return Number.isFinite(t) ? t : null;
}

/**
 * Effective status for API consumers: a pending job past its expiry is
 * reported as "expired" (the local worker refuses to run it), and a job
 * cancelled because of expiry keeps that meaning. Nothing is fabricated -
 * running jobs are reported as running with no progress percentage.
 */
export function effectiveOvertureStatus(job: JobLike, now: Date = new Date()): string {
  if (job.status === "pending") {
    const expires = payloadExpiresAt(job.payload);
    if (expires !== null && expires < now.getTime()) return "expired";
  }
  if (job.status === "cancelled" && /expired/i.test(String(job.error ?? ""))) return "expired";
  return job.status;
}

/** Strip key-like strings/control characters from worker errors. */
export function sanitizeOvertureError(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const clean = String(value)
    .replace(/\b(?:sk|key|tok|gsk|xai)[-_][A-Za-z0-9_-]{8,}\b/g, "[redacted]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]")
    .replace(/[\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return clean ? clean.slice(0, 400) : null;
}

export interface EnqueueOvertureResult {
  job: {
    id: string;
    status: string;
    createdAt: Date;
    payload: unknown;
  };
  duplicate: boolean;
}

/**
 * Enqueue one overture.places job for a tenant. Runs inside the per-tenant
 * capacity lock so the duplicate check, quota reservation and insert are
 * atomic. Returns the existing job instead of creating a second one when the
 * same idempotency key (or, without a key, the same logical request while one
 * is still pending/running) is submitted again.
 *
 * Quota: the plan's dataSourceDaily limit (when set) caps Overture jobs per
 * tenant per UTC day. Cancelled jobs release their reservation; completed,
 * failed and still-queued jobs count, matching the records actually created.
 */
export async function enqueueOvertureJob(params: {
  tenantId: string;
  actorId: string;
  input: OvertureJobInput;
  idempotencyKey?: string | null;
}): Promise<EnqueueOvertureResult> {
  const { tenantId, actorId, input } = params;
  const idempotencyKey = params.idempotencyKey ?? input.idempotencyKey ?? null;
  const fingerprint = overtureFingerprint(input);
  const icpIds = Array.from(new Set(input.icpIds));

  return withTenantCapacityLock(tenantId, async (tx) => {
    if (icpIds.length > 0) {
      const rows = await tx.idealCustomerProfile.findMany({
        where: { tenantId, id: { in: icpIds }, status: "approved" },
        select: { id: true },
      });
      if (rows.length !== icpIds.length) throw new OvertureIcpNotApprovedError();
    }

    const recent = await tx.automationJob.findMany({
      where: { tenantId, jobType: OVERTURE_PLACES_JOB },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, status: true, error: true, createdAt: true, payload: true },
    });
    const now = new Date();
    for (const row of recent) {
      const payload = row.payload as { idempotencyKey?: unknown; fingerprint?: unknown } | null;
      if (idempotencyKey && payload?.idempotencyKey === idempotencyKey) {
        if (payload?.fingerprint && payload.fingerprint !== fingerprint) {
          throw new OvertureIdempotencyConflictError();
        }
        return { job: row, duplicate: true };
      }
      if (
        !idempotencyKey &&
        payload?.fingerprint === fingerprint &&
        ["pending", "running"].includes(effectiveOvertureStatus(row, now))
      ) {
        return { job: row, duplicate: true };
      }
    }

    const limits = await getTenantPlanLimits(tenantId, tx);
    if (limits.dataSourceDaily !== null) {
      const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
      const used = await tx.automationJob.count({
        where: {
          tenantId,
          jobType: OVERTURE_PLACES_JOB,
          createdAt: { gte: dayStart },
          status: { not: "cancelled" },
        },
      });
      if (used >= limits.dataSourceDaily) {
        throw new OvertureQuotaError(
          `Daily data-source run limit reached (${limits.dataSourceDaily}). Try again tomorrow.`
        );
      }
    }

    const expiresAt = new Date(now.getTime() + OVERTURE_JOB_EXPIRES_MS);
    const job = await tx.automationJob.create({
      data: {
        tenantId,
        jobType: OVERTURE_PLACES_JOB,
        status: "pending",
        attempts: 0,
        maxAttempts: OVERTURE_MAX_ATTEMPTS,
        runAt: now,
        payload: {
          bbox: input.bbox,
          country: input.country,
          locality: input.locality,
          categories: input.categories,
          maxResults: input.maxResults,
          release: input.release,
          timeoutMs: input.timeoutMs,
          icpIds,
          idempotencyKey,
          fingerprint,
          expiresAt: expiresAt.toISOString(),
          requestedBy: actorId,
          source: "overture_maps",
        },
      },
      select: { id: true, status: true, createdAt: true, payload: true },
    });
    return { job, duplicate: false };
  });
}

export async function getOvertureJobForTenant(tenantId: string, jobId: string) {
  return prisma.automationJob.findFirst({
    where: { id: jobId, tenantId, jobType: OVERTURE_PLACES_JOB },
  });
}

/**
 * The tenant-scoped ResearchRun written by the local worker for this job
 * (criteria.jobId). Recent runs only - a job's run is created when it
 * completes, so it is among the newest overture_places runs.
 */
export async function getOvertureResearchRun(tenantId: string, jobId: string) {
  const runs = await prisma.researchRun.findMany({
    where: { tenantId, discoveryType: "overture_places" },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return (
    runs.find(
      (run) => (run.criteria as { jobId?: unknown } | null)?.jobId === jobId
    ) ?? null
  );
}

/** Local-worker availability for this tenant (connector availability is separate). */
export async function getOvertureWorkerAvailability(tenantId: string) {
  const rows = await prisma.localWorker.findMany({
    where: { tenantId },
    orderBy: { lastHeartbeatAt: "desc" },
    take: 5,
    select: { status: true, lastHeartbeatAt: true },
  });
  const worker = pickOnlineWorker(rows);
  const fresh =
    worker?.lastHeartbeatAt !== null &&
    worker?.lastHeartbeatAt !== undefined &&
    Date.now() - worker.lastHeartbeatAt.getTime() <= WORKER_ONLINE_WINDOW_MS;
  const online = worker?.status === "online" && fresh;
  return {
    online,
    status: online ? "online" : "offline",
    lastHeartbeatAt: worker?.lastHeartbeatAt?.toISOString() ?? null,
  };
}

export type CancelOvertureResult =
  | { kind: "not_found" }
  | { kind: "conflict"; status: string }
  | { kind: "cancelled"; status: string; jobId: string };

/**
 * Cancel a pending or running overture job. Pending jobs are cancelled
 * immediately; running jobs are marked cancelled and the local worker polls
 * the job row while executing, kills the Python process and does not
 * overwrite the cancelled state. Expired pending jobs become "expired".
 */
export async function cancelOvertureJob(params: {
  tenantId: string;
  jobId: string;
}): Promise<CancelOvertureResult> {
  const { tenantId, jobId } = params;
  const job = await getOvertureJobForTenant(tenantId, jobId);
  if (!job) return { kind: "not_found" };
  const now = new Date();
  const effective = effectiveOvertureStatus(job, now);

  if (job.status === "pending" && effective === "expired") {
    await prisma.automationJob.updateMany({
      where: { id: job.id, tenantId, status: "pending" },
      data: {
        status: "cancelled",
        error: "Job expired before execution",
        leaseExpiresAt: null,
        finishedAt: now,
      },
    });
    return { kind: "cancelled", status: "expired", jobId: job.id };
  }
  if (job.status !== "pending" && job.status !== "running") {
    return { kind: "conflict", status: effective };
  }
  const res = await prisma.automationJob.updateMany({
    where: { id: job.id, tenantId, status: { in: ["pending", "running"] } },
    data: {
      status: "cancelled",
      error: "Cancelled by user",
      leaseExpiresAt: null,
      finishedAt: now,
    },
  });
  if (res.count !== 1) {
    // Raced with the worker finishing: report the fresh state honestly.
    const fresh = await getOvertureJobForTenant(tenantId, jobId);
    return { kind: "conflict", status: fresh ? effectiveOvertureStatus(fresh) : effective };
  }
  return { kind: "cancelled", status: "cancelled", jobId: job.id };
}
