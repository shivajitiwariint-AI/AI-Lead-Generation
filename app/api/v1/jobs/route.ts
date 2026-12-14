export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";

const jobSchema = z.object({
  jobType: z.string(),
  status: z.string().optional(),
  tenantId: z.string().optional(),
});

export async function GET(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx);
  if (denied) return denied;

  const { searchParams } = new URL(req.url);
  // Never trust a client-supplied tenantId: pin to the caller's workspace.
  // Super Admin may inspect any company's jobs explicitly.
  const requestedTenantId = searchParams.get("tenantId");
  const tenantId = ctx.isSuperAdmin && requestedTenantId ? requestedTenantId : ctx.tenantId!;
  const jobType = searchParams.get("jobType") || undefined;
  const status = searchParams.get("status") || undefined;

  const where: any = { tenantId };
  if (jobType) where.jobType = jobType;
  if (status) where.status = status;

  // Master Phase 7 observability: ?summary=1 returns queue counts +
  // last/next run timestamps for the resolved tenant.
  if (searchParams.get("summary") === "1") {
    const [grouped, lastRun, nextRun, total] = await Promise.all([
      prisma.automationJob.groupBy({
        by: ["status"],
        where: { tenantId },
        _count: { status: true },
      }),
      prisma.automationJob.findFirst({
        where: { tenantId, status: { in: ["completed", "failed", "dead_letter"] } },
        orderBy: { updatedAt: "desc" },
        select: { updatedAt: true },
      }),
      prisma.automationJob.findFirst({
        where: { tenantId, status: "pending" },
        orderBy: { runAt: "asc" },
        select: { runAt: true },
      }),
      prisma.automationJob.count({ where: { tenantId } }),
    ]);
    const counts: Record<string, number> = {
      pending: 0,
      running: 0,
      completed: 0,
      failed: 0,
      dead_letter: 0,
      cancelled: 0,
    };
    for (const row of grouped) counts[row.status] = row._count.status;
    return NextResponse.json({
      summary: {
        ...counts,
        total,
        lastRunAt: lastRun?.updatedAt ?? null,
        nextRunAt: nextRun?.runAt ?? null,
      },
    });
  }

  const jobs = await prisma.automationJob.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  return NextResponse.json(jobs);
}

export async function POST(req: NextRequest) {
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
    const data = jobSchema.parse(body);

    const job = await prisma.automationJob.create({
      data: {
        tenantId: ctx.tenantId!,
        jobType: data.jobType,
        status: "pending",
        runAt: new Date(),
        payload: "{}",
      },
    });

    return NextResponse.json(job, { status: 201 });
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
