export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/activity";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import { isModuleAllowedForTenant } from "@/lib/module-access";
import { DISCOVERY_SOURCES } from "@/lib/discovery-source-registry";
import {
  OVERTURE_ATTRIBUTION,
  OVERTURE_PLACES_JOB,
  OvertureIdempotencyConflictError,
  OvertureIcpNotApprovedError,
  OvertureQuotaError,
  effectiveOvertureStatus,
  enqueueOvertureJob,
  getOvertureWorkerAvailability,
  overtureFingerprint,
  overtureJobInputSchema,
} from "@/lib/overture-jobs";

const json = (value: unknown, status = 200) =>
  NextResponse.json(value, { status, headers: { "Cache-Control": "no-store" } });
const fail = (code: string, message: string, status: number) =>
  json({ error: { code, message } }, status);

function connectorSummary(datasetRelease: string | null | undefined) {
  return {
    sourceId: "overture_places",
    name: "Overture Maps Places (open data)",
    execution: "local_worker",
    accessMethod: "local_worker_open_data",
    cost: "free",
    datasetRelease: datasetRelease ?? null,
    attribution: OVERTURE_ATTRIBUTION,
  };
}

function requestSummary(payload: unknown) {
  const p = (payload ?? {}) as Record<string, unknown>;
  return {
    bbox: p.bbox ?? null,
    country: p.country ?? "",
    locality: p.locality ?? "",
    categories: Array.isArray(p.categories) ? p.categories : [],
    maxResults: typeof p.maxResults === "number" ? p.maxResults : null,
    release: typeof p.release === "string" ? p.release : null,
    timeoutMs: typeof p.timeoutMs === "number" ? p.timeoutMs : null,
    icpIds: Array.isArray(p.icpIds) ? p.icpIds : [],
    expiresAt: typeof p.expiresAt === "string" ? p.expiresAt : null,
  };
}

/**
 * POST /api/v1/research/overture-jobs
 *
 * Enqueues an overture.places AutomationJob for the authenticated tenant and
 * returns 202 immediately. The bounded DuckDB query runs later on the
 * owner's local worker; this request never waits for it. Tenant identity is
 * derived only from the server-side auth context - a client-supplied
 * tenantId is rejected by the strict schema.
 */
export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) return fail("UNAUTHENTICATED", "Sign in required", 401);
  const denied = authorizeTenant(ctx, {
    module: "research",
    permission: "leads:write",
    activeSubscription: true,
  });
  if (denied) return denied;
  if (ctx.tenantSlug === "platform") return fail("FORBIDDEN", "Select a company workspace.", 403);

  const source = DISCOVERY_SOURCES.find((item) => item.id === "overture_places");
  if (!source || source.status !== "verified") {
    return fail("SOURCE_UNAVAILABLE", "The Overture Places connector is not available.", 503);
  }

  const rl = await checkSharedRateLimit(
    [`overture-job:tenant:${ctx.tenantId}`, `overture-job:user:${ctx.userId}`],
    10,
    60 * 1000
  );
  if (!rl.allowed) return fail("RATE_LIMIT", "Too many Overture job submissions - wait a minute.", 429);

  const headerKey = req.headers.get("idempotency-key")?.trim() || null;
  if (headerKey && !/^[A-Za-z0-9._-]{8,128}$/.test(headerKey)) {
    return fail("VALIDATION_ERROR", "Idempotency-Key must be 8-128 safe characters.", 400);
  }

  let input: z.infer<typeof overtureJobInputSchema>;
  try {
    input = overtureJobInputSchema.parse(await req.json());
  } catch (error) {
    if (error instanceof z.ZodError) {
      const fields = error.issues.slice(0, 8).map((issue) => ({
        path: issue.path.join(".") || "request",
        message: issue.message,
      }));
      return json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message:
              "Check these fields: " + fields.map((f) => `${f.path} (${f.message})`).join("; "),
            fields,
          },
        },
        400
      );
    }
    return fail("VALIDATION_ERROR", "Provide a bounding box, open-data authorization and bounded limits.", 400);
  }

  if (input.icpIds.length > 0 && !isModuleAllowedForTenant(ctx.enabledModules, "icps")) {
    return fail("MODULE_DISABLED", "ICP Profiles module is not enabled for this company.", 403);
  }

  try {
    const { job, duplicate } = await enqueueOvertureJob({
      tenantId: ctx.tenantId,
      actorId: ctx.userId,
      input,
      idempotencyKey: headerKey ?? input.idempotencyKey ?? null,
    });
    if (!duplicate) {
      await recordAudit({
        tenantId: ctx.tenantId,
        actorId: ctx.userId,
        actorType: "user",
        action: "overture.job.enqueued",
        category: "research",
        targetType: "automation_job",
        targetId: job.id,
        metadata: {
          jobType: OVERTURE_PLACES_JOB,
          fingerprint: overtureFingerprint(input),
          release: input.release,
          maxResults: input.maxResults,
        },
      });
    }
    const worker = await getOvertureWorkerAvailability(ctx.tenantId);
    const request = requestSummary(job.payload);
    return json(
      {
        jobId: job.id,
        id: job.id,
        jobType: OVERTURE_PLACES_JOB,
        status: effectiveOvertureStatus(job as { status: string; payload: unknown }),
        duplicate,
        createdAt: job.createdAt.toISOString(),
        expiresAt: request.expiresAt,
        attempts: 0,
        maxAttempts: 2,
        worker,
        connector: connectorSummary(typeof request.release === "string" ? request.release : input.release),
        note:
          "Job queued for the local worker. Poll GET /api/v1/research/overture-jobs/<jobId> for status and results.",
      },
      202
    );
  } catch (error) {
    if (error instanceof OvertureQuotaError) return fail(error.code, error.message, error.status);
    if (error instanceof OvertureIcpNotApprovedError) return fail(error.code, error.message, error.status);
    if (error instanceof OvertureIdempotencyConflictError) return fail(error.code, error.message, error.status);
    return fail("SERVER_ERROR", "The Overture job could not be queued.", 500);
  }
}

/** Recent overture.places jobs for the authenticated tenant (no records). */
export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) return fail("UNAUTHENTICATED", "Sign in required", 401);
  const denied = authorizeTenant(ctx, { module: "research", permission: "leads:read" });
  if (denied) return denied;

  const jobs = await prisma.automationJob.findMany({
    where: { tenantId: ctx.tenantId, jobType: OVERTURE_PLACES_JOB },
    orderBy: { createdAt: "desc" },
    take: 25,
  });
  const worker = await getOvertureWorkerAvailability(ctx.tenantId);
  const now = new Date();
  return json({
    worker,
    connector: connectorSummary(null),
    jobs: jobs.map((job) => {
      const request = requestSummary(job.payload);
      return {
        jobId: job.id,
        id: job.id,
        jobType: job.jobType,
        status: effectiveOvertureStatus(job, now),
        storedStatus: job.status,
        createdAt: job.createdAt.toISOString(),
        startedAt: job.startedAt?.toISOString() ?? null,
        completedAt: job.finishedAt?.toISOString() ?? null,
        attempts: job.attempts,
        maxAttempts: job.maxAttempts,
        expiresAt: request.expiresAt,
        request,
      };
    }),
  });
}
