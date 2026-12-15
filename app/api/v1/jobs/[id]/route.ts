export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/activity";
import { canReplay } from "@/lib/jobs/queue-policy";
import { getOvertureResearchRun, sanitizeOvertureError } from "@/lib/overture-jobs";
import { getWebsiteResearchRun, WEBSITE_LIGHTHOUSE_JOB } from "@/lib/website-jobs";

/**
 * GET /api/v1/jobs/[id]
 * Tenant-scoped single-job status. For locally executed jobs
 * (overture.places, website.lighthouse) the linked ResearchRun written by
 * the worker is included once completed. Cross-tenant ids return 404.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx);
  if (denied) return denied;
  const job = await prisma.automationJob.findFirst({
    where: { id: params.id, tenantId: ctx.tenantId },
  });
  if (!job) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Job not found" } },
      { status: 404 }
    );
  }
  let run = null;
  if (job.status === "completed") {
    if (job.jobType === WEBSITE_LIGHTHOUSE_JOB) {
      run = await getWebsiteResearchRun(ctx.tenantId, job.id);
    } else if (job.jobType === "overture.places") {
      run = await getOvertureResearchRun(ctx.tenantId, job.id);
    }
  }
  return NextResponse.json(
    {
      job: {
        id: job.id,
        jobType: job.jobType,
        status: job.status,
        attempts: job.attempts,
        maxAttempts: job.maxAttempts,
        createdAt: job.createdAt.toISOString(),
        startedAt: job.startedAt?.toISOString() ?? null,
        completedAt: job.finishedAt?.toISOString() ?? null,
        error: sanitizeOvertureError(job.error),
      },
      researchRun: run
        ? {
            id: run.id,
            discoveryType: run.discoveryType,
            status: run.status,
            foundCount: run.foundCount,
            results: Array.isArray(run.results) ? run.results : [],
            criteria: run.criteria ?? null,
          }
        : null,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

// Master Phase 7: manual status writes are restricted to safe transitions.
// - replay (action:"replay" or status:"pending"): failed/dead_letter → pending
// - status:"cancelled": pending → cancelled
// Attempts/errors/internal states (running/completed/dead_letter) cannot be
// forged through this endpoint.
const jobUpdateSchema = z.object({
  status: z.enum(["pending", "cancelled"]).optional(),
  action: z.enum(["replay"]).optional(),
  error: z.string().nullable().optional(),
});

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { permission: "settings:write" });
  if (denied) return denied;

  try {
    const body = await req.json();
    const data = jobUpdateSchema.parse(body);

    const job = await prisma.automationJob.findFirst({
      where: { id: params.id, tenantId: ctx.tenantId! },
    });
    if (!job) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Job not found" } },
        { status: 404 }
      );
    }

    const wantsReplay = data.action === "replay" || data.status === "pending";

    if (wantsReplay) {
      if (!canReplay(job.status)) {
        return NextResponse.json(
          {
            error: {
              code: "CONFLICT",
              message: `Only failed or dead-letter jobs can be replayed (current: ${job.status})`,
            },
          },
          { status: 409 }
        );
      }
      const updated = await prisma.automationJob.update({
        where: { id: job.id },
        data: {
          status: "pending",
          attempts: 0,
          error: null,
          runAt: new Date(),
          leaseExpiresAt: null,
          finishedAt: null,
        },
      });
      await recordAudit({
        tenantId: ctx.tenantId!,
        actorId: ctx.userId,
        actorType: "user",
        action: "job.replayed",
        category: "workflow",
        targetType: "automation_job",
        targetId: job.id,
        metadata: { jobType: job.jobType, previousStatus: job.status },
      });
      return NextResponse.json(updated);
    }

    if (data.status === "cancelled") {
      if (job.status !== "pending") {
        return NextResponse.json(
          {
            error: {
              code: "CONFLICT",
              message: `Only pending jobs can be cancelled (current: ${job.status})`,
            },
          },
          { status: 409 }
        );
      }
      const updated = await prisma.automationJob.update({
        where: { id: job.id },
        data: { status: "cancelled", leaseExpiresAt: null, finishedAt: new Date() },
      });
      await recordAudit({
        tenantId: ctx.tenantId!,
        actorId: ctx.userId,
        actorType: "user",
        action: "job.cancelled",
        category: "workflow",
        targetType: "automation_job",
        targetId: job.id,
        metadata: { jobType: job.jobType },
      });
      return NextResponse.json(updated);
    }

    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: "Specify action 'replay' or status 'cancelled'" } },
      { status: 400 }
    );
  } catch (error: any) {
    if (error.name === "ZodError") {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: error.message } },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: error.message } },
      { status: 500 }
    );
  }
}
