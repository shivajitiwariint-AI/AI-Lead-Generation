export const dynamic = "force-dynamic";

import { logger } from "@/lib/logger";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { recordAudit, recordLeadActivity } from "@/lib/activity";

const dateInput = z
  .string()
  .refine((value) => !Number.isNaN(new Date(value).getTime()), "Invalid date");

const createTaskSchema = z.object({
  title: z.string().min(1).max(300),
  notes: z.string().max(5000).optional().nullable(),
  dueAt: dateInput.nullable().optional(),
  priority: z.enum(["low", "normal", "high"]).optional(),
  assignedTo: z.string().optional().nullable(),
});

async function requireLead(tenantId: string, leadId: string) {
  return prisma.lead.findFirst({
    where: { id: leadId, tenantId },
    select: { id: true },
  });
}

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "leads", permission: "leads:read" });
  if (denied) return denied;

  const lead = await requireLead(ctx.tenantId, params.id);
  if (!lead) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Lead not found" } },
      { status: 404 }
    );
  }

  const status = req.nextUrl.searchParams.get("status");
  const tasks = await prisma.leadTask.findMany({
    where: {
      tenantId: ctx.tenantId,
      leadId: params.id,
      ...(status ? { status } : {}),
    },
    orderBy: [{ status: "asc" }, { dueAt: "asc" }, { createdAt: "desc" }],
    take: 200,
  });

  return NextResponse.json({ data: tasks });
}

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  if (!ctx.permissions.includes("leads:write") && !ctx.isSuperAdmin) {
    return NextResponse.json(
      { error: { code: "FORBIDDEN", message: "Missing permission: leads:write" } },
      { status: 403 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "leads", permission: "leads:write" });
  if (denied) return denied;

  try {
    const body = await req.json();
    const data = createTaskSchema.parse(body);
    const lead = await requireLead(ctx.tenantId, params.id);
    if (!lead) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Lead not found" } },
        { status: 404 }
      );
    }

    const task = await prisma.leadTask.create({
      data: {
        tenantId: ctx.tenantId,
        leadId: params.id,
        title: data.title,
        notes: data.notes ?? null,
        dueAt: data.dueAt ? new Date(data.dueAt) : null,
        priority: data.priority ?? "normal",
        status: "open",
        assignedTo: data.assignedTo ?? null,
        createdBy: ctx.userId,
      },
    });

    await recordLeadActivity({
      tenantId: ctx.tenantId,
      leadId: params.id,
      actorId: ctx.userId,
      activityType: "task_created",
      payload: {
        taskId: task.id,
        title: task.title,
        dueAt: task.dueAt ? task.dueAt.toISOString() : null,
        priority: task.priority,
      },
    });
    await recordAudit({
      tenantId: ctx.tenantId,
      actorId: ctx.userId,
      actorType: "user",
      action: "lead.task_created",
      category: "lead",
      targetType: "lead",
      targetId: params.id,
      metadata: { taskId: task.id, title: task.title, dueAt: task.dueAt?.toISOString() ?? null },
    });

    return NextResponse.json(task, { status: 201 });
  } catch (error: any) {
    if (error?.name === "ZodError") {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: error.message } },
        { status: 400 }
      );
    }
    logger.error("Create lead task error:", error);
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: "Failed to create task" } },
      { status: 500 }
    );
  }
}
