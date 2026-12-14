export const dynamic = "force-dynamic";

import { logger } from "@/lib/logger";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { recordAudit, recordLeadActivity } from "@/lib/activity";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import { validateLeadStatusTransition } from "@/lib/lead-status";
import { isValidTimezone, resolveTimezone, validateMeetingWindow } from "@/lib/meetings";

const dateInput = z
  .string()
  .refine((value) => !Number.isNaN(new Date(value).getTime()), "Invalid date");

const createMeetingSchema = z.object({
  leadId: z.string().min(1),
  title: z.string().min(1).max(300),
  startsAt: dateInput,
  endsAt: dateInput,
  status: z.enum(["proposed", "scheduled"]).optional(),
  timezone: z
    .string()
    .max(50)
    .refine((value) => isValidTimezone(value), "Unknown timezone")
    .optional(),
  location: z.string().max(300).optional().nullable(),
  meetingUrl: z.string().url().max(500).optional().nullable(),
  notes: z.string().max(5000).optional().nullable(),
});

export async function GET(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "leads", permission: "leads:read" });
  if (denied) return denied;
  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status") || undefined;
  const rows = await prisma.meeting.findMany({
    where: {
      tenantId: ctx.tenantId,
      ...(status ? { status } : {}),
    },
    orderBy: { startsAt: "asc" },
    take: 100,
  });
  const leadIds = Array.from(new Set(rows.map((r) => r.leadId)));
  const leads = leadIds.length
    ? await prisma.lead.findMany({
        where: { id: { in: leadIds }, tenantId: ctx.tenantId },
        select: { id: true, name: true, company: true, email: true },
      })
    : [];
  const map = new Map(leads.map((l) => [l.id, l]));
  return NextResponse.json({
    data: rows.map((r) => ({ ...r, lead: map.get(r.leadId) ?? null })),
  });
}

export async function POST(req: NextRequest) {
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

  const rl = await checkSharedRateLimit(
    [`meetings-create:tenant:${ctx.tenantId}`, `meetings-create:user:${ctx.userId}`],
    30,
    60 * 1000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many meeting changes — slow down." } },
      { status: 429 }
    );
  }

  try {
    const data = createMeetingSchema.parse(await req.json());

    const lead = await prisma.lead.findFirst({
      where: { id: data.leadId, tenantId: ctx.tenantId },
      select: { id: true, name: true, status: true, ownerId: true },
    });
    if (!lead) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Lead not found" } },
        { status: 404 }
      );
    }

    const startsAt = new Date(data.startsAt);
    const endsAt = new Date(data.endsAt);
    const windowError = validateMeetingWindow({ startsAt, endsAt, requireFuture: true });
    if (windowError) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: windowError } },
        { status: 400 }
      );
    }

    const tenant = await prisma.tenant.findUnique({
      where: { id: ctx.tenantId },
      select: { timezone: true },
    });
    const status = data.status ?? "scheduled";

    const meeting = await prisma.meeting.create({
      data: {
        tenantId: ctx.tenantId,
        leadId: lead.id,
        title: data.title,
        startsAt,
        endsAt,
        status,
        timezone: resolveTimezone(data.timezone, tenant?.timezone ?? "UTC"),
        location: data.location ?? null,
        meetingUrl: data.meetingUrl ?? null,
        notes: data.notes ?? null,
        createdBy: "manual",
      },
    });

    let leadStatusChanged: string | null = null;
    if (status === "scheduled" && lead.status !== "meeting_scheduled") {
      const transition = validateLeadStatusTransition(lead.status, "meeting_scheduled");
      if (transition.allowed) {
        await prisma.lead.update({
          where: { id: lead.id },
          data: { status: "meeting_scheduled" },
        });
        leadStatusChanged = "meeting_scheduled";
      }
    }

    await Promise.all([
      recordLeadActivity({
        tenantId: ctx.tenantId,
        leadId: lead.id,
        actorId: ctx.userId,
        activityType: "meeting_created",
        payload: {
          meetingId: meeting.id,
          title: meeting.title,
          startsAt: meeting.startsAt.toISOString(),
          endsAt: meeting.endsAt.toISOString(),
          timezone: meeting.timezone,
          status: meeting.status,
          leadStatusChanged,
        },
      }),
      recordAudit({
        tenantId: ctx.tenantId,
        actorId: ctx.userId,
        actorType: "user",
        action: "meeting.created",
        category: "lead",
        targetType: "meeting",
        targetId: meeting.id,
        metadata: {
          leadId: lead.id,
          startsAt: startsAt.toISOString(),
          timezone: meeting.timezone,
          status,
        },
      }),
    ]);

    return NextResponse.json({ ...meeting, lead }, { status: 201 });
  } catch (err: any) {
    if (err?.name === "ZodError") {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: err.message } },
        { status: 400 }
      );
    }
    logger.error("Create meeting error:", err);
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: "Failed to create meeting" } },
      { status: 500 }
    );
  }
}
