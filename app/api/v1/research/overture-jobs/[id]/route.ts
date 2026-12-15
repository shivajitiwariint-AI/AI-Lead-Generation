export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/activity";
import {
  OVERTURE_ATTRIBUTION,
  OVERTURE_PLACES_JOB,
  cancelOvertureJob,
  effectiveOvertureStatus,
  getOvertureJobForTenant,
  getOvertureResearchRun,
  getOvertureWorkerAvailability,
  sanitizeOvertureError,
} from "@/lib/overture-jobs";

const json = (value: unknown, status = 200) =>
  NextResponse.json(value, { status, headers: { "Cache-Control": "no-store" } });
const fail = (code: string, message: string, status: number) =>
  json({ error: { code, message } }, status);

const cancelSchema = z
  .object({
    action: z.literal("cancel").optional(),
    status: z.literal("cancelled").optional(),
  })
  .strict()
  .refine((value) => value.action === "cancel" || value.status === "cancelled", {
    message: "Specify action 'cancel' or status 'cancelled'",
  });

/**
 * GET /api/v1/research/overture-jobs/[id]
 *
 * Tenant-scoped status and results for one overture.places job. Another
 * tenant's job is indistinguishable from a missing one (404). No progress
 * percentage is fabricated - the local worker reports only lifecycle states.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) return fail("UNAUTHENTICATED", "Sign in required", 401);
  const denied = authorizeTenant(ctx, { module: "research", permission: "leads:read" });
  if (denied) return denied;

  let job = await getOvertureJobForTenant(ctx.tenantId, params.id);
  if (!job) return fail("NOT_FOUND", "Job not found", 404);

  const now = new Date();
  if (job.status === "pending" && effectiveOvertureStatus(job, now) === "expired") {
    // Persist the expiry so neither the local worker nor later reads run it.
    await prisma.automationJob.updateMany({
      where: { id: job.id, tenantId: ctx.tenantId, status: "pending" },
      data: {
        status: "cancelled",
        error: "Job expired before execution",
        leaseExpiresAt: null,
        finishedAt: now,
      },
    });
    job = (await getOvertureJobForTenant(ctx.tenantId, params.id)) ?? job;
  }

  const effective = effectiveOvertureStatus(job, now);
  const worker = await getOvertureWorkerAvailability(ctx.tenantId);
  const run = job.status === "completed" ? await getOvertureResearchRun(ctx.tenantId, job.id) : null;
  const records = Array.isArray(run?.results) ? run.results : [];
  const payload = (job.payload ?? {}) as Record<string, unknown>;
  const criteria = (run?.criteria ?? {}) as Record<string, unknown>;

  return json({
    jobId: job.id,
    id: job.id,
    jobType: job.jobType,
    status: effective,
    storedStatus: job.status,
    createdAt: job.createdAt.toISOString(),
    startedAt: job.startedAt?.toISOString() ?? null,
    completedAt: job.finishedAt?.toISOString() ?? null,
    updatedAt: job.updatedAt.toISOString(),
    attempts: job.attempts,
    maxAttempts: job.maxAttempts,
    resultCount: run ? run.foundCount : 0,
    researchRunId: run?.id ?? null,
    error: sanitizeOvertureError(job.error),
    expiresAt: typeof payload.expiresAt === "string" ? payload.expiresAt : null,
    worker,
    connector: {
      sourceId: "overture_places",
      name: "Overture Maps Places (open data)",
      execution: "local_worker",
      accessMethod: "local_worker_open_data",
      cost: "free",
      datasetRelease:
        typeof payload.release === "string"
          ? payload.release
          : ((criteria.request as { release?: string } | undefined)?.release ?? null),
      attribution: OVERTURE_ATTRIBUTION,
    },
    request: {
      bbox: payload.bbox ?? null,
      country: payload.country ?? "",
      locality: payload.locality ?? "",
      categories: Array.isArray(payload.categories) ? payload.categories : [],
      maxResults: typeof payload.maxResults === "number" ? payload.maxResults : null,
      release: typeof payload.release === "string" ? payload.release : null,
      timeoutMs: typeof payload.timeoutMs === "number" ? payload.timeoutMs : null,
      icpIds: Array.isArray(payload.icpIds) ? payload.icpIds : [],
    },
    researchRun: run
      ? {
          id: run.id,
          status: run.status,
          foundCount: run.foundCount,
          createdAt: run.createdAt.toISOString(),
          startedAt: run.startedAt?.toISOString() ?? null,
          completedAt: run.completedAt?.toISOString() ?? null,
          meta: criteria.meta ?? null,
          attribution: typeof criteria.attribution === "string" ? criteria.attribution : OVERTURE_ATTRIBUTION,
          results: records,
        }
      : null,
  });
}

/**
 * PATCH /api/v1/research/overture-jobs/[id]  { "action": "cancel" }
 *
 * Cancels a pending or running job. Running jobs are cancelled cooperatively:
 * the local worker polls the job row, kills the DuckDB process and preserves
 * the cancelled state. Terminal jobs return 409.
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) return fail("UNAUTHENTICATED", "Sign in required", 401);
  const denied = authorizeTenant(ctx, {
    module: "research",
    permission: "leads:write",
    activeSubscription: true,
  });
  if (denied) return denied;

  try {
    cancelSchema.parse(await req.json());
  } catch {
    return fail("VALIDATION_ERROR", "Specify action 'cancel' or status 'cancelled'.", 400);
  }

  const result = await cancelOvertureJob({ tenantId: ctx.tenantId, jobId: params.id });
  if (result.kind === "not_found") return fail("NOT_FOUND", "Job not found", 404);
  if (result.kind === "conflict") {
    return fail(
      "CONFLICT",
      `Only a pending or running job can be cancelled (current: ${result.status})`,
      409
    );
  }
  await recordAudit({
    tenantId: ctx.tenantId,
    actorId: ctx.userId,
    actorType: "user",
    action: "overture.job.cancelled",
    category: "research",
    targetType: "automation_job",
    targetId: result.jobId,
    metadata: { jobType: OVERTURE_PLACES_JOB, effectiveStatus: result.status },
  });
  return json({ jobId: result.jobId, id: result.jobId, status: result.status, cancelled: true });
}
