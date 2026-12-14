export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/activity";
import {
  MAX_UPLOAD_BASE64_CHARS,
  MAX_UPLOAD_BYTES,
  mergeAttachments,
  sanitizeMessageForClient,
  validateAttachments,
} from "@/lib/email-attachments";

/**
 * Attachments may arrive as a public link, an uploaded file, or (for files
 * uploaded earlier) just a name that is matched back to the stored bytes.
 */
const attachmentSchema = z.object({
  name: z.string().min(1).max(200),
  url: z.string().url().max(2000).optional(),
  content: z.string().max(MAX_UPLOAD_BASE64_CHARS).optional(),
  mimeType: z.string().max(200).optional(),
  size: z.number().int().nonnegative().max(MAX_UPLOAD_BYTES).optional(),
});

const editSchema = z.object({
  subject: z.string().max(500).optional(),
  body: z.string().max(20000).optional(),
  toAddress: z.string().email().optional(),
  attachments: z.array(attachmentSchema).max(10).optional(),
});

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "emails", permission: "messages:read" });
  if (denied) return denied;
  const message = await prisma.message.findFirst({
    where: { id: params.id, tenantId: ctx.tenantId },
  });
  if (!message) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Email not found" } },
      { status: 404 }
    );
  }
  return NextResponse.json(sanitizeMessageForClient(message));
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "emails", permission: "messages:send" });
  if (denied) return denied;
  try {
    const body = await req.json();
    const data = editSchema.parse(body);
    const existing = await prisma.message.findFirst({
      where: { id: params.id, tenantId: ctx.tenantId },
    });
    if (!existing) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Email not found" } },
        { status: 404 }
      );
    }
    if (["sent", "provider_accepted", "delivered", "simulated", "sending"].includes(existing.status)) {
      return NextResponse.json(
        { error: { code: "CONFLICT", message: "Cannot edit an email that has been sent or is being sent" } },
        { status: 409 }
      );
    }

    const existingMeta = (existing.meta as Record<string, unknown> | null) ?? {};
    let attachments: ReturnType<typeof mergeAttachments> | undefined;
    if (data.attachments !== undefined) {
      attachments = mergeAttachments(existingMeta.attachments, data.attachments);
      const attachmentError = validateAttachments(attachments);
      if (attachmentError) {
        return NextResponse.json(
          { error: { code: "VALIDATION_ERROR", message: attachmentError } },
          { status: 400 }
        );
      }
    }

    // Master Phase 6: editing approved content invalidates the approval —
    // the message returns to pending_review and needs fresh approval. The
    // content hash at dispatch is the backstop for any other write path.
    const contentChanged =
      (data.subject !== undefined && data.subject !== existing.subject) ||
      (data.body !== undefined && data.body !== existing.body) ||
      (data.toAddress !== undefined && data.toAddress !== existing.toAddress) ||
      attachments !== undefined;
    const approvalInvalidated = existing.status === "approved" && contentChanged;
    const { contentHash: _dropped, ...metaWithoutHash } = existingMeta;

    const updated = await prisma.message.update({
      where: { id: params.id },
      data: {
        subject: data.subject ?? existing.subject,
        body: data.body ?? existing.body,
        toAddress: data.toAddress ?? existing.toAddress,
        status: approvalInvalidated
          ? "pending_review"
          : existing.status === "approved" || existing.status === "pending_review"
            ? existing.status
            : "draft",
        approvedBy: approvalInvalidated ? null : undefined,
        approvedAt: approvalInvalidated ? null : undefined,
        meta: (
          attachments !== undefined
            ? { ...(approvalInvalidated ? metaWithoutHash : existingMeta), attachments: attachments as any }
            : approvalInvalidated
              ? metaWithoutHash
              : undefined
        ) as any,
      },
    });

    if (approvalInvalidated) {
      await prisma.approvalItem.create({
        data: {
          tenantId: ctx.tenantId,
          itemType: "email",
          itemRefId: params.id,
          title: `Re-approval needed: email to ${updated.toAddress ?? existing.toAddress}`,
          summary: updated.subject ?? "",
          payload: { messageId: params.id, leadId: existing.leadId, to: updated.toAddress ?? existing.toAddress, subject: updated.subject },
          status: "pending",
        },
      });
    }

    await recordAudit({
      tenantId: ctx.tenantId,
      actorId: ctx.userId,
      actorType: "user",
      action: approvalInvalidated ? "email.approval_invalidated" : "email.edited",
      category: "email",
      targetType: "message",
      targetId: params.id,
      metadata: { fields: Object.keys(data), approvalInvalidated },
    });
    return NextResponse.json(sanitizeMessageForClient(updated));
  } catch (err: any) {
    if (err?.name === "ZodError") {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: err.message } },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: err.message } },
      { status: 500 }
    );
  }
}
