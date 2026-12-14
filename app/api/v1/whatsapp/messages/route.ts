export const dynamic = "force-dynamic";

import { logger } from "@/lib/logger";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/activity";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import { validateWhatsAppText } from "@/lib/whatsapp";

const draftSchema = z.object({
  leadId: z.string().min(1),
  body: z.string().min(1).max(4096),
});

/**
 * Create a WhatsApp reply draft (Master Phase 13). Nothing is sent here: the
 * draft enters the same approval queue as email (content-hash bound), and
 * POST /api/v1/emails/[id]/send dispatches it after approval.
 */
export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "emails", permission: "messages:read" });
  if (denied) return denied;

  const rl = await checkSharedRateLimit(
    [`whatsapp-draft:tenant:${ctx.tenantId}`, `whatsapp-draft:user:${ctx.userId}`],
    30,
    60 * 1000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many WhatsApp drafts — slow down." } },
      { status: 429 }
    );
  }

  try {
    const data = draftSchema.parse(await req.json());
    const textError = validateWhatsAppText(data.body);
    if (textError) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: textError } },
        { status: 400 }
      );
    }

    const lead = await prisma.lead.findFirst({
      where: { id: data.leadId, tenantId: ctx.tenantId },
      select: { id: true, name: true, phone: true, status: true },
    });
    if (!lead) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Lead not found" } },
        { status: 404 }
      );
    }
    if (!lead.phone) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "This lead has no phone number." } },
        { status: 400 }
      );
    }
    if (["unsubscribed", "won", "lost", "disqualified"].includes(lead.status)) {
      return NextResponse.json(
        {
          error: {
            code: "LEAD_CLOSED",
            message: "Lead has opted out or the opportunity is closed.",
          },
        },
        { status: 422 }
      );
    }

    const message = await prisma.message.create({
      data: {
        tenantId: ctx.tenantId,
        leadId: lead.id,
        channel: "whatsapp",
        direction: "outbound",
        status: "pending_review",
        subject: null,
        body: data.body.trim(),
        toAddress: lead.phone,
        fromAddress: null,
        generatedBy: "manual",
        meta: { whatsapp: true, draft: true } as any,
      },
    });

    await prisma.approvalItem.create({
      data: {
        tenantId: ctx.tenantId,
        itemType: "whatsapp",
        itemRefId: message.id,
        title: `WhatsApp reply to ${lead.name}`,
        summary: data.body.trim().slice(0, 120),
        payload: { messageId: message.id, leadId: lead.id, to: lead.phone },
        status: "pending",
      },
    });

    await recordAudit({
      tenantId: ctx.tenantId,
      actorId: ctx.userId,
      actorType: "user",
      action: "whatsapp.draft_created",
      category: "email",
      targetType: "message",
      targetId: message.id,
      metadata: { leadId: lead.id, to: lead.phone },
    });

    return NextResponse.json(message, { status: 201 });
  } catch (err: any) {
    if (err?.name === "ZodError") {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: err.message } },
        { status: 400 }
      );
    }
    logger.error("Create WhatsApp draft error:", err);
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: "Failed to create the WhatsApp draft" } },
      { status: 500 }
    );
  }
}
