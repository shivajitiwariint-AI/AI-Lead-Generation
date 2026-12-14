export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { approveEmail, rejectEmail } from "@/lib/ai/email";
import { recordAudit } from "@/lib/activity";
import { sanitizeMessageForClient } from "@/lib/email-attachments";

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "emails", permission: "messages:approve" });
  if (denied) return denied;
  try {
    const body = await req.json().catch(() => ({}));
    const note = body.note ? String(body.note) : undefined;
    const updated = await approveEmail({
      tenantId: ctx.tenantId,
      messageId: params.id,
      actorId: ctx.userId,
      note,
    });
    return NextResponse.json(sanitizeMessageForClient(updated));
  } catch (err: any) {
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: err.message } },
      { status: 400 }
    );
  }
}
