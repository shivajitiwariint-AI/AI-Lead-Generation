export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/activity";
import { canReplay } from "@/lib/jobs/queue-policy";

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
