export const dynamic = "force-dynamic";

import { logger } from "@/lib/logger";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { recordAudit, recordLeadActivity } from "@/lib/activity";
import { validateLeadStatusTransition } from "@/lib/lead-status";
import {
  isValidTimezone,
  validateMeetingTransition,
  validateMeetingWindow,
} from "@/lib/meetings";

const dateInput = z
  .string()
  .refine((value) => !Number.isNaN(new Date(value).getTime()), "Invalid date");

const patchSchema = z
  .object({
    status: z.enum(["proposed", "scheduled", "completed", "canceled"]).optional(),
    startsAt: dateInput.optional(),
    endsAt: dateInput.optional(),
    title: z.string().min(1).max(300).optional(),
    notes: z.string().max(5000).nullable().optional(),
    timezone: z
      .string()
      .max(50)
      .refine((value) => isValidTimezone(value), "Unknown timezone")
      .optional(),
    location: z.string().max(300).nullable().optional(),
    meetingUrl: z.string().url().max(500).nullable().optional(),
    outcome: z.string().max(300).nullable().optional(),
    cancelReason: z.string().max(300).nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "Nothing to update");

export async function PATCH(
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
  const denied = authorizeTenant(ctx, { module: "leads", permission: "leads:write" });
  if (denied) return denied;
  try {
    const data = patchSchema.parse(await req.json());
    const existing = await prisma.meeting.findFirst({
      where: { id: params.id, tenantId: ctx.tenantId },
    });
    if (!existing) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Meeting not found" } },
        { status: 404 }
      );
    }

    if (data.status) {
      const transition = validateMeetingTransition(existing.status, data.status);
      if (!transition.allowed) {
        return NextResponse.json(
          {
            error: {
              code: "INVALID_STATUS_TRANSITION",
              message: transition.reason ?? "This meeting change is not allowed",
            },
          },
          { status: 422 }
        );
      }
    }

    const startsAt = data.startsAt ? new Date(data.startsAt) : existing.startsAt;
    const endsAt = data.endsAt ? new Date(data.endsAt) : existing.endsAt;
    const rescheduling = data.startsAt !== undefined || data.endsAt !== undefined;
    if (rescheduling) {
      const windowError = validateMeetingWindow({ startsAt, endsAt });
      if (windowError) {
        return NextResponse.json(
          { error: { code: "VALIDATION_ERROR", message: windowError } },
          { status: 400 }
        );
      }
    }
    if (data.status === "canceled" && !data.cancelReason && !existing.cancelReason) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Record why the meeting was canceled.",
          },
        },
        { status: 400 }
      );
    }
    if (data.status === "completed" && !data.outcome && !existing.outcome) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Record the meeting outcome before completing it.",
          },
        },
        { status: 400 }
      );
    }

    const updated = await prisma.meeting.update({
      where: { id: params.id },
      data: {
        ...(data.status ? { status: data.status } : {}),
        ...(data.startsAt ? { startsAt } : {}),
        ...(data.endsAt ? { endsAt } : {}),
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.notes !== undefined ? { notes: data.notes } : {}),
        ...(data.timezone !== undefined ? { timezone: data.timezone } : {}),
        ...(data.location !== undefined ? { location: data.location } : {}),
        ...(data.meetingUrl !== undefined ? { meetingUrl: data.meetingUrl } : {}),
        ...(data.outcome !== undefined ? { outcome: data.outcome } : {}),
        ...(data.cancelReason !== undefined ? { cancelReason: data.cancelReason } : {}),
        // A rescheduled or reopened meeting needs a fresh reminder.
        ...(rescheduling || data.status ? { reminderSentAt: null } : {}),
      },
    });

    const lead = await prisma.lead.findFirst({
      where: { id: existing.leadId, tenantId: ctx.tenantId },
      select: { id: true, status: true, ownerId: true },
    });

    let leadStatusChanged: string | null = null;
    if (lead && data.status === "scheduled" && lead.status !== "meeting_scheduled") {
      const transition = validateLeadStatusTransition(lead.status, "meeting_scheduled");
      if (transition.allowed) {
        await prisma.lead.update({
          where: { id: lead.id },
          data: { status: "meeting_scheduled" },
        });
        leadStatusChanged = "meeting_scheduled";
      }
    }
    if (lead && data.status === "canceled" && lead.status === "meeting_scheduled") {
      const otherOpen = await prisma.meeting.count({
        where: {
          tenantId: ctx.tenantId,
          leadId: lead.id,
          id: { not: existing.id },
          status: { in: ["proposed", "scheduled"] },
        },
      });
      if (otherOpen === 0) {
        const transition = validateLeadStatusTransition(lead.status, "contacted");
        if (transition.allowed) {
          await prisma.lead.update({
            where: { id: lead.id },
            data: { status: "contacted" },
          });
          leadStatusChanged = "contacted";
        }
      }
    }

    // Completing a meeting with a recorded outcome leaves a concrete next
    // step instead of the lead silently stalling.
    let nextStepTaskId: string | null = null;
    if (lead && data.status === "completed" && updated.outcome) {
      const title = `Follow up after meeting: ${updated.title}`.slice(0, 300);
      const existingTask = await prisma.leadTask.findFirst({
        where: { tenantId: ctx.tenantId, leadId: lead.id, title, status: "open" },
        select: { id: true },
      });
      if (existingTask) {
        nextStepTaskId = existingTask.id;
      } else {
        const dueAt = new Date(updated.endsAt.getTime() + 24 * 60 * 60 * 1000);
        const task = await prisma.leadTask.create({
          data: {
            tenantId: ctx.tenantId,
            leadId: lead.id,
            title,
            notes: updated.outcome,
            dueAt,
            priority: "high",
            status: "open",
            assignedTo: lead.ownerId,
            createdBy: ctx.userId,
          },
        });
        nextStepTaskId = task.id;
      }
    }

    await Promise.all([
      recordLeadActivity({
        tenantId: ctx.tenantId,
        leadId: existing.leadId,
        actorId: ctx.userId,
        activityType: `meeting_${data.status ?? "updated"}`,
        payload: {
          meetingId: params.id,
          status: updated.status,
          startsAt: updated.startsAt.toISOString(),
          outcome: updated.outcome,
          cancelReason: updated.cancelReason,
          leadStatusChanged,
          nextStepTaskId,
        },
      }),
      recordAudit({
        tenantId: ctx.tenantId,
        actorId: ctx.userId,
        actorType: "user",
        action: `meeting.${data.status ?? "updated"}`,
        category: "lead",
        targetType: "meeting",
        targetId: params.id,
        metadata: {
          leadId: existing.leadId,
          startsAt: startsAt.toISOString(),
          previousStatus: existing.status,
          newStatus: updated.status,
          leadStatusChanged,
        },
      }),
    ]);

    return NextResponse.json({ ...updated, leadStatusChanged, nextStepTaskId });
  } catch (err: any) {
    if (err?.name === "ZodError") {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: err.message } },
        { status: 400 }
      );
    }
    logger.error("Update meeting error:", err);
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: "Failed to update meeting" } },
      { status: 500 }
    );
  }
}
