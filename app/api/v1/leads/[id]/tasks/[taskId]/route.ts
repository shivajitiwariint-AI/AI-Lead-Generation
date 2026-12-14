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

const updateTaskSchema = z.object({
  title: z.string().min(1).max(300).optional(),
  notes: z.string().max(5000).nullable().optional(),
  dueAt: dateInput.nullable().optional(),
  priority: z.enum(["low", "normal", "high"]).optional(),
  status: z.enum(["open", "done", "canceled"]).optional(),
  assignedTo: z.string().nullable().optional(),
});

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string; taskId: string } }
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
    const data = updateTaskSchema.parse(body);

    const existing = await prisma.leadTask.findFirst({
      where: { id: params.taskId, leadId: params.id, tenantId: ctx.tenantId },
    });
    if (!existing) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Task not found" } },
        { status: 404 }
      );
    }

    const task = await prisma.leadTask.update({
      where: { id: existing.id },
      data: {
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.notes !== undefined ? { notes: data.notes } : {}),
        ...(data.dueAt !== undefined
          ? { dueAt: data.dueAt === null ? null : new Date(data.dueAt) }
          : {}),
        ...(data.priority !== undefined ? { priority: data.priority } : {}),
        ...(data.assignedTo !== undefined ? { assignedTo: data.assignedTo } : {}),
        ...(data.status !== undefined
          ? {
              status: data.status,
              completedAt:
                data.status === "done"
                  ? (existing.completedAt ?? new Date())
                  : null,
            }
          : {}),
      },
    });

    await recordLeadActivity({
      tenantId: ctx.tenantId,
      leadId: params.id,
      actorId: ctx.userId,
      activityType: data.status === "done" ? "task_completed" : "task_updated",
      payload: {
        taskId: task.id,
        title: task.title,
        status: task.status,
        priority: task.priority,
      },
    });
    await recordAudit({
      tenantId: ctx.tenantId,
      actorId: ctx.userId,
      actorType: "user",
      action: "lead.task_updated",
      category: "lead",
      targetType: "lead",
      targetId: params.id,
      metadata: { taskId: task.id, status: task.status, fields: Object.keys(data) },
    });

    return NextResponse.json(task);
  } catch (error: any) {
    if (error?.name === "ZodError") {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: error.message } },
        { status: 400 }
      );
    }
    logger.error("Update lead task error:", error);
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: "Failed to update task" } },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string; taskId: string } }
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

  const existing = await prisma.leadTask.findFirst({
    where: { id: params.taskId, leadId: params.id, tenantId: ctx.tenantId },
  });
  if (!existing) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Task not found" } },
      { status: 404 }
    );
  }

  await prisma.leadTask.delete({ where: { id: existing.id } });
  await recordLeadActivity({
    tenantId: ctx.tenantId,
    leadId: params.id,
    actorId: ctx.userId,
    activityType: "task_deleted",
    payload: { taskId: existing.id, title: existing.title },
  });
  await recordAudit({
    tenantId: ctx.tenantId,
    actorId: ctx.userId,
    actorType: "user",
    action: "lead.task_deleted",
    category: "lead",
    targetType: "lead",
    targetId: params.id,
    metadata: { taskId: existing.id, title: existing.title },
  });

  return NextResponse.json({ ok: true });
}
