export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import { sanitizeMessageForClient } from "@/lib/email-attachments";
import { safeError } from "@/lib/utils";

const messageSchema = z.object({
  leadId: z.string().optional().nullable(),
  conversationId: z.string().optional().nullable(),
  channel: z.enum(["email", "whatsapp"]),
  providerId: z.string().optional().nullable(),
  status: z.string().optional(),
  approvedBy: z.string().optional().nullable(),
});

export async function GET(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "emails", permission: "messages:read" });
  if (denied) return denied;

  const rl = await checkSharedRateLimit(
    [`messages-list:tenant:${ctx.tenantId}`, `messages-list:user:${ctx.userId}`],
    60,
    60 * 1000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many requests — slow down." } },
      { status: 429, headers: { "X-RateLimit-Remaining": String(rl.remaining), "X-RateLimit-Reset": String(rl.resetAt) } }
    );
  }

  const { searchParams } = new URL(req.url);
  const page = parseInt(searchParams.get("page") || "1", 10);
  const limit = Math.min(parseInt(searchParams.get("limit") || "20", 10), 100);

  const [messages, total] = await Promise.all([
    prisma.message.findMany({
      where: { tenantId: ctx.tenantId! },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.message.count({ where: { tenantId: ctx.tenantId! } }),
  ]);

  return NextResponse.json({
    data: messages.map(sanitizeMessageForClient),
    meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
}

export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "emails", permission: "messages:send" });
  if (denied) return denied;

  const rl = await checkSharedRateLimit(
    [`messages-create:tenant:${ctx.tenantId}`, `messages-create:user:${ctx.userId}`],
    30,
    60 * 1000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many requests — slow down." } },
      { status: 429, headers: { "X-RateLimit-Remaining": String(rl.remaining), "X-RateLimit-Reset": String(rl.resetAt) } }
    );
  }

  try {
    const body = await req.json();
    const data = messageSchema.parse(body);

    // Referenced lead/conversation must belong to this workspace.
    if (data.leadId) {
      const lead = await prisma.lead.findFirst({
        where: { id: data.leadId, tenantId: ctx.tenantId! },
        select: { id: true },
      });
      if (!lead) {
        return NextResponse.json(
          { error: { code: "NOT_FOUND", message: "Lead not found in this workspace" } },
          { status: 404 }
        );
      }
    }
    if (data.conversationId) {
      const conversation = await prisma.conversation.findFirst({
        where: { id: data.conversationId, tenantId: ctx.tenantId! },
        select: { id: true },
      });
      if (!conversation) {
        return NextResponse.json(
          { error: { code: "NOT_FOUND", message: "Conversation not found in this workspace" } },
          { status: 404 }
        );
      }
    }

    // Default to draft - requires approval before sending. approvedBy is
    // never accepted from the client; only the approval flow sets it.
    const message = await prisma.message.create({
      data: {
        tenantId: ctx.tenantId!,
        leadId: data.leadId ?? null,
        conversationId: data.conversationId ?? null,
        channel: data.channel,
        providerId: data.providerId ?? null,
        status: "draft",
        approvedBy: null,
      },
    });

    return NextResponse.json(sanitizeMessageForClient(message), { status: 201 });
  } catch (error: any) {
    if (error.name === "ZodError") {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: error.message } },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: safeError(error) } },
      { status: 500 }
    );
  }
}
