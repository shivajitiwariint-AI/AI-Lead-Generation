export const dynamic = "force-dynamic";

import { logger } from "@/lib/logger";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { recordAudit, recordLeadActivity } from "@/lib/activity";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import {
  isKnownLeadStatus,
  validateLeadStatusTransition,
} from "@/lib/lead-status";
import { parseDealValue } from "@/lib/revenue";

const dateInput = z
  .string()
  .refine((value) => !Number.isNaN(new Date(value).getTime()), "Invalid date");

const updateLeadSchema = z.object({
  name: z.string().optional(),
  email: z.string().email().optional().nullable(),
  phone: z.string().optional().nullable(),
  company: z.string().optional().nullable(),
  website: z.string().url().optional().nullable(),
  industry: z.string().optional().nullable(),
  location: z.string().optional().nullable(),
  requirement: z.string().optional().nullable(),
  status: z
    .string()
    .refine((value) => isKnownLeadStatus(value), "Unknown lead status")
    .optional(),
  ownerId: z.string().optional().nullable(),
  dealValue: z.number().min(0).max(1_000_000_000).nullable().optional(),
  dealCurrency: z.literal("INR").optional(),
  expectedCloseDate: dateInput.nullable().optional(),
  paymentStatus: z.enum(["unpaid", "partial", "paid", "refunded", "waived"]).optional(),
  lostReason: z.string().max(300).nullable().optional(),
});

export async function GET(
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
  const denied = authorizeTenant(ctx, { module: "leads", permission: "leads:read" });
  if (denied) return denied;

  const lead = await prisma.lead.findFirst({
    where: { id: params.id, tenantId: ctx.tenantId! },
  });

  if (!lead) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Lead not found" } },
      { status: 404 }
    );
  }

  const owner = lead.ownerId
    ? await prisma.user.findUnique({
        where: { id: lead.ownerId },
        select: { id: true, name: true, email: true },
      })
    : null;

  return NextResponse.json({
    ...lead,
    ownerName: owner?.name ?? owner?.email ?? null,
    ownerEmail: owner?.email ?? null,
  });
}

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

  if (!ctx.permissions.includes("leads:write") && !ctx.isSuperAdmin) {
    return NextResponse.json(
      { error: { code: "FORBIDDEN", message: "Missing permission: leads:write" } },
      { status: 403 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "leads", permission: "leads:write" });
  if (denied) return denied;

  const rl = await checkSharedRateLimit(
    [`leads-update:tenant:${ctx.tenantId}`, `leads-update:user:${ctx.userId}`],
    60,
    60 * 1000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many lead updates — slow down." } },
      { status: 429, headers: { "X-RateLimit-Remaining": String(rl.remaining), "X-RateLimit-Reset": String(rl.resetAt) } }
    );
  }

  try {
    const body = await req.json();
    const data = updateLeadSchema.parse(body);

    // Changing a verified contact needs re-verification before automated
    // outreach may target the new address/number again.
    const existingLead = await prisma.lead.findFirst({
      where: { id: params.id, tenantId: ctx.tenantId! },
      select: {
        id: true,
        email: true,
        phone: true,
        status: true,
        verificationStatus: true,
        dealValue: true,
        paymentStatus: true,
        closedAt: true,
        lostReason: true,
      },
    });
    if (!existingLead) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Lead not found" } },
        { status: 404 }
      );
    }

    // State-transition rules (Master Phase 11): a won deal or an
    // unsubscribed contact cannot be silently reopened, and a lost deal can
    // only return through nurture or a fresh call.
    if (data.status && data.status !== existingLead.status) {
      const transition = validateLeadStatusTransition(existingLead.status, data.status);
      if (!transition.allowed) {
        return NextResponse.json(
          {
            error: {
              code: "INVALID_STATUS_TRANSITION",
              message: transition.reason ?? "This status change is not allowed",
            },
          },
          { status: 422 }
        );
      }
    }

    const nextDealValue =
      data.dealValue !== undefined
        ? parseDealValue(data.dealValue)
        : parseDealValue(existingLead.dealValue);
    if (
      data.status === "won" &&
      existingLead.status !== "won" &&
      (nextDealValue === null || nextDealValue <= 0)
    ) {
      return NextResponse.json(
        {
          error: {
            code: "DEAL_VALUE_REQUIRED",
            message: "Record the deal amount before marking this lead won.",
          },
        },
        { status: 422 }
      );
    }

    const contactChanged =
      (data.email !== undefined && data.email !== existingLead.email) ||
      (data.phone !== undefined && data.phone !== existingLead.phone);

    const becomingClosed =
      Boolean(data.status) &&
      ["won", "lost", "disqualified"].includes(data.status as string) &&
      !["won", "lost", "disqualified"].includes(existingLead.status);
    const reopening =
      ["lost", "disqualified"].includes(existingLead.status) &&
      Boolean(data.status) &&
      !["lost", "disqualified", "won", "unsubscribed"].includes(data.status as string);

    const lead = await prisma.lead.update({
      where: { id: params.id, tenantId: ctx.tenantId! },
      data: {
        name: data.name,
        email: data.email,
        phone: data.phone,
        company: data.company,
        website: data.website,
        industry: data.industry,
        location: data.location,
        requirement: data.requirement,
        status: data.status,
        ownerId: data.ownerId,
        ...(data.dealValue !== undefined
          ? { dealValue: data.dealValue === null ? null : parseDealValue(data.dealValue) }
          : {}),
        ...(data.dealCurrency !== undefined ? { dealCurrency: data.dealCurrency } : {}),
        ...(data.expectedCloseDate !== undefined
          ? {
              expectedCloseDate:
                data.expectedCloseDate === null ? null : new Date(data.expectedCloseDate),
            }
          : {}),
        ...(data.paymentStatus !== undefined ? { paymentStatus: data.paymentStatus } : {}),
        ...(data.lostReason !== undefined ? { lostReason: data.lostReason } : {}),
        ...(becomingClosed ? { closedAt: new Date() } : {}),
        ...(reopening ? { closedAt: null } : {}),
        ...(reopening && data.lostReason === undefined ? { lostReason: null } : {}),
        ...(data.status === "contacted" && existingLead.status !== "contacted"
          ? { lastContactedAt: new Date() }
          : {}),
        ...(contactChanged ? { verificationStatus: "needs_review" } : {}),
      },
    });

    if (data.status && data.status !== existingLead.status) {
      await recordLeadActivity({
        tenantId: ctx.tenantId!,
        leadId: params.id,
        actorId: ctx.userId,
        activityType: "status_changed",
        payload: {
          previousStatus: existingLead.status,
          newStatus: data.status,
          dealValue: parseDealValue(lead.dealValue),
          paymentStatus: lead.paymentStatus,
        },
      });
    }

    const dealTouched =
      data.dealValue !== undefined ||
      data.dealCurrency !== undefined ||
      data.expectedCloseDate !== undefined ||
      data.paymentStatus !== undefined ||
      data.lostReason !== undefined;
    if (dealTouched && !(data.status && data.status !== existingLead.status)) {
      await recordLeadActivity({
        tenantId: ctx.tenantId!,
        leadId: params.id,
        actorId: ctx.userId,
        activityType: "deal_updated",
        payload: {
          dealValue: parseDealValue(lead.dealValue),
          paymentStatus: lead.paymentStatus,
          expectedCloseDate: lead.expectedCloseDate
            ? lead.expectedCloseDate.toISOString()
            : null,
          lostReason: lead.lostReason,
        },
      });
    }

    await recordAudit({
      tenantId: ctx.tenantId,
      actorId: ctx.userId,
      actorType: "user",
      action: "lead.updated",
      category: "lead",
      targetType: "lead",
      targetId: params.id,
      metadata: {
        fields: Object.keys(data).filter((k) => (data as any)[k] !== undefined),
        ...(data.status && data.status !== existingLead.status
          ? { previousStatus: existingLead.status, newStatus: data.status }
          : {}),
        ...(dealTouched ? { dealValue: parseDealValue(lead.dealValue) } : {}),
      },
    });

    return NextResponse.json(lead);
  } catch (error: any) {
    if (error.name === "ZodError") {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: error.message } },
        { status: 400 }
      );
    }
    logger.error("Update lead error:", error);
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: "Failed to update lead" } },
      { status: 500 }
    );
  }
}

export async function DELETE(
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

  if (!ctx.permissions.includes("leads:delete") && !ctx.isSuperAdmin) {
    return NextResponse.json(
      { error: { code: "FORBIDDEN", message: "Missing permission: leads:delete" } },
      { status: 403 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "leads", permission: "leads:delete" });
  if (denied) return denied;

  const rl = await checkSharedRateLimit(
    [`leads-delete:tenant:${ctx.tenantId}`, `leads-delete:user:${ctx.userId}`],
    10,
    60 * 1000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many lead deletions — slow down." } },
      { status: 429, headers: { "X-RateLimit-Remaining": String(rl.remaining), "X-RateLimit-Reset": String(rl.resetAt) } }
    );
  }

  const tenantId = ctx.tenantId!;
  const whereLead = { id: params.id, tenantId };

  const lead = await prisma.lead.findFirst({ where: whereLead });
  if (!lead) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Lead not found" } },
      { status: 404 }
    );
  }

  // Delete ALL related data for this lead (order matters for ids lookup)
  const messages = await prisma.message.findMany({
    where: { leadId: params.id, tenantId },
    select: { id: true },
  });
  const messageIds = messages.map((m) => m.id);

  await prisma.$transaction([
    prisma.message.deleteMany({ where: { leadId: params.id, tenantId } }),
    prisma.leadSource.deleteMany({ where: { leadId: params.id, tenantId } }),
    prisma.leadActivity.deleteMany({ where: { leadId: params.id, tenantId } }),
    prisma.leadTask.deleteMany({ where: { leadId: params.id, tenantId } }),
    prisma.leadQualificationResult.deleteMany({ where: { leadId: params.id, tenantId } }),
    prisma.followupTask.deleteMany({ where: { leadId: params.id, tenantId } }),
    prisma.campaignLead.deleteMany({ where: { leadId: params.id, tenantId } }),
    prisma.meeting.deleteMany({ where: { leadId: params.id, tenantId } }),
    prisma.leadRequirementValue.deleteMany({ where: { leadId: params.id, tenantId } }),
    prisma.consentRecord.deleteMany({ where: { leadId: params.id, tenantId } }),
  ]);

  if (messageIds.length > 0) {
    await prisma.approvalItem.deleteMany({
      where: { tenantId, itemRefId: { in: messageIds } },
    });
  }

  // Detach linked conversations instead of deleting the whole thread
  await prisma.conversation.updateMany({
    where: { leadId: params.id, tenantId },
    data: { leadId: null },
  });

  await prisma.lead.delete({ where: whereLead });

  await recordAudit({
    tenantId,
    actorId: ctx.userId,
    actorType: "user",
    action: "lead.deleted",
    category: "lead",
    targetType: "lead",
    targetId: params.id,
    metadata: { leadName: lead.name, email: lead.email, deletedMessages: messageIds.length },
  });

  return NextResponse.json({
    ok: true,
    deleted: { messages: messageIds.length },
  });
}
