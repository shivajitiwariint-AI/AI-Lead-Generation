export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/ai/email";
import { sendWhatsAppMessage } from "@/lib/whatsapp";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import { sanitizeMessageForClient } from "@/lib/email-attachments";

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "emails", permission: "messages:send" });
  if (denied) return denied;

  // Email sending cap: 100 / hour / tenant (shared via Redis when available)
  const rl = await checkSharedRateLimit(
    [`email-send:tenant:${ctx.tenantId}`, `email-send:user:${ctx.userId}`],
    100,
    60 * 60 * 1000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Email sending limit reached — wait an hour and try again." } },
      { status: 429, headers: { "X-RateLimit-Remaining": String(rl.remaining), "X-RateLimit-Reset": String(rl.resetAt) } }
    );
  }

  try {
    const existing = await prisma.message.findFirst({
      where: { id: params.id, tenantId: ctx.tenantId },
      select: { channel: true },
    });
    if (!existing) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Message not found" } },
        { status: 404 }
      );
    }

    // One approval lifecycle for every outbound channel: WhatsApp messages
    // are dispatched by the same endpoint after human approval.
    const result =
      existing.channel === "whatsapp"
        ? await sendWhatsAppMessage({
            tenantId: ctx.tenantId,
            messageId: params.id,
            actorId: ctx.userId,
          })
        : await sendEmail({
            tenantId: ctx.tenantId,
            messageId: params.id,
            actorId: ctx.userId,
            actorType: "user",
          });
    const message = await prisma.message.findUnique({ where: { id: params.id } });
    return NextResponse.json({
      ...result,
      message: message ? sanitizeMessageForClient(message) : message,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: err.message } },
      { status: 400 }
    );
  }
}
