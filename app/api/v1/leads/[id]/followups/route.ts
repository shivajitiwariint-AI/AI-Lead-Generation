export const dynamic = "force-dynamic";

import { logger } from "@/lib/logger";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import crypto from "crypto";

const followupSchema = z.object({
  dueAt: z.string().datetime(),
  idempotencyKey: z.string().optional(),
  campaignId: z.string().uuid().optional(),
});

export async function POST(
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
    const data = followupSchema.parse(body);

    // The lead must belong to this workspace before scheduling a follow-up.
    const lead = await prisma.lead.findFirst({
      where: { id: params.id, tenantId: ctx.tenantId! },
      select: { id: true },
    });
    if (!lead) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Lead not found" } },
        { status: 404 }
      );
    }

    const idempotencyKey = data.idempotencyKey || crypto.randomUUID();

    // Optional campaign link: the campaign must belong to this workspace.
    let campaignId: string | null = null;
    if (data.campaignId) {
      const campaign = await prisma.campaign.findFirst({
        where: { id: data.campaignId, tenantId: ctx.tenantId! },
        select: { id: true },
      });
      if (!campaign) {
        return NextResponse.json(
          { error: { code: "NOT_FOUND", message: "Campaign not found" } },
          { status: 404 }
        );
      }
      campaignId = campaign.id;
    }

    // Idempotency is scoped to this workspace — never return another
    // company's task for a colliding key.
    const existing = await prisma.followupTask.findFirst({
      where: { idempotencyKey, tenantId: ctx.tenantId! },
    });
    if (existing) {
      return NextResponse.json(existing);
    }

    const followup = await prisma.followupTask.create({
      data: {
        tenantId: ctx.tenantId!,
        leadId: params.id,
        dueAt: new Date(data.dueAt),
        idempotencyKey,
        campaignId,
        status: "pending",
      },
    });

    await prisma.leadActivity.create({
      data: {
        tenantId: ctx.tenantId!,
        leadId: params.id,
        actorId: ctx.userId,
        activityType: "followup_scheduled",
        payload: JSON.stringify({ dueAt: data.dueAt, followupId: followup.id }),
      },
    });

    return NextResponse.json(followup, { status: 201 });
  } catch (error: any) {
    if (error.name === "ZodError") {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: error.message } },
        { status: 400 }
      );
    }
    logger.error("Create follow-up error:", error);
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: "Failed to create follow-up" } },
      { status: 500 }
    );
  }
}
