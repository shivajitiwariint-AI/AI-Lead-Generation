export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { createHmac } from "crypto";
import { prisma } from "@/lib/prisma";
import { recordAudit, recordLeadActivity } from "@/lib/activity";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import { handleBounceWebhook } from "@/lib/smtp";

/**
 * Secure webhook receiver (Resend delivery events + generic signed webhooks).
 * Signature: HMAC-SHA256(WEBHOOK_SECRET, rawBody) sent as
 *   x-webhook-signature (hex) or x-resend-signature.
 * Idempotent via WebhookEvent.externalId uniqueness.
 */
export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const rl = await checkSharedRateLimit([`webhook:ip:${ip}`], 200, 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json({ error: { code: "RATE_LIMIT", message: "Too many webhook requests" } }, { status: 429 });
  }

  const secret = (process.env.WEBHOOK_SECRET ?? process.env.RESEND_WEBHOOK_SECRET ?? "").trim();
  if (!secret || secret.length < 16) {
    return NextResponse.json({ error: { code: "NOT_CONFIGURED", message: "Webhook secret not configured" } }, { status: 503 });
  }

  const raw = await req.text();
  const sig = (req.headers.get("x-webhook-signature") ?? req.headers.get("x-resend-signature") ?? "").trim();
  const expected = createHmac("sha256", secret).update(raw).digest("hex");
  let valid = false;
  try {
    const a = Buffer.from(sig, "utf8");
    const b = Buffer.from(expected, "utf8");
    valid = a.length === b.length && createHmac("sha256", secret).update(raw).digest("hex") === sig;
  } catch {}
  if (!valid) {
    await recordAudit({
      tenantId: null,
      actorType: "system",
      action: "webhook.rejected",
      category: "security",
      targetType: "webhook_event",
      targetId: null,
      metadata: { reason: "invalid signature", ip },
    }).catch(() => {});
    return NextResponse.json({ error: { code: "INVALID_SIGNATURE", message: "Invalid signature" } }, { status: 401 });
  }

  let body: any = {};
  try {
    body = JSON.parse(raw || "{}");
  } catch {
    return NextResponse.json({ error: { code: "VALIDATION_ERROR", message: "Invalid JSON" } }, { status: 400 });
  }

  const eventId = String(body?.eventId ?? body?.id ?? `wh_${Date.now()}`);
  const type = String(body?.type ?? body?.event ?? "email.event");

  // Resolve the message: internal id (legacy) or the provider message id
  // stored in meta at dispatch (Master Phase 6).
  const externalMessageId = String(body?.data?.email_id ?? body?.email_id ?? body?.messageId ?? "");
  let relatedMessage: any = null;
  if (externalMessageId) {
    relatedMessage =
      (await prisma.message.findUnique({ where: { id: externalMessageId } }).catch(() => null)) ??
      (await prisma.message
        .findFirst({ where: { meta: { path: ["providerMessageId"], equals: externalMessageId } } as any })
        .catch(() => null));
  }
  const tenantId = relatedMessage?.tenantId ?? "platform";

  const existing = await prisma.webhookEvent.findUnique({ where: { externalEventId: eventId } }).catch(() => null);
  if (existing) {
    return NextResponse.json({ ok: true, duplicate: true });
  }

  await prisma.webhookEvent.create({
    data: {
      tenantId,
      provider: "resend",
      externalEventId: eventId,
      processedAt: new Date(),
    },
  }).catch(() => {});

  await recordAudit({
    tenantId,
    actorType: "system",
    action: "webhook.received",
    category: "security",
    targetType: "webhook_event",
    targetId: eventId,
    metadata: { type, externalMessageId },
  }).catch(() => {});

  // Master Phase 6: delivery-state reconciliation from provider events.
  // "delivered" is only ever set from a confirmed provider event — never
  // from mere acceptance at send time.
  if (relatedMessage && relatedMessage.status !== "delivered") {
    const msg = relatedMessage;
    const meta = { ...(msg.meta as object ?? {}), webhookEvent: type };
    if (/delivered/i.test(type)) {
      await prisma.message.update({
        where: { id: msg.id },
        data: { status: "delivered", meta: { ...meta, deliveryStatus: "delivered", deliveredAt: new Date().toISOString() } },
      });
      // Master Phase 9: linked follow-up completes with a delivered outcome.
      const followupTaskId = (msg.meta as any)?.followupTaskId;
      if (followupTaskId) {
        await prisma.followupTask
          .updateMany({
            where: { id: followupTaskId, tenantId: msg.tenantId },
            data: { status: "completed", outcome: "delivered" },
          })
          .catch(() => {});
      }
      if (msg.leadId) {
        await recordLeadActivity({
          tenantId: msg.tenantId,
          leadId: msg.leadId,
          actorId: null,
          activityType: "email_delivered",
          payload: { messageId: msg.id, to: msg.toAddress, providerEvent: type },
        }).catch(() => {});
      }
      await recordAudit({
        tenantId: msg.tenantId,
        actorType: "system",
        action: "email.delivered",
        category: "email",
        targetType: "message",
        targetId: msg.id,
        metadata: { providerEvent: type, to: msg.toAddress },
      }).catch(() => {});
    } else if (/bounce|complain/i.test(type)) {
      await prisma.message.update({
        where: { id: msg.id },
        data: { status: "bounced", meta: { ...meta, deliveryStatus: "bounced" } },
      });
      const followupTaskId = (msg.meta as any)?.followupTaskId;
      if (followupTaskId) {
        await prisma.followupTask
          .updateMany({
            where: { id: followupTaskId, tenantId: msg.tenantId },
            data: { status: "failed", outcome: "bounced" },
          })
          .catch(() => {});
      }
      if (msg.toAddress) {
        await handleBounceWebhook({
          tenantId: msg.tenantId,
          to: msg.toAddress,
          bounceReason: /complain/i.test(type) ? "complaint" : "resend_bounced",
        }).catch(() => {});
      }
      if (msg.leadId) {
        await recordLeadActivity({
          tenantId: msg.tenantId,
          leadId: msg.leadId,
          actorId: null,
          activityType: "email_bounced",
          payload: { messageId: msg.id, to: msg.toAddress, providerEvent: type },
        }).catch(() => {});
      }
      await recordAudit({
        tenantId: msg.tenantId,
        actorType: "system",
        action: "email.bounced",
        category: "email",
        targetType: "message",
        targetId: msg.id,
        metadata: { providerEvent: type, to: msg.toAddress },
      }).catch(() => {});
    } else if (/fail/i.test(type)) {
      await prisma.message.update({
        where: { id: msg.id },
        data: { status: "failed", meta: { ...meta, deliveryStatus: "failed" } },
      });
      await recordAudit({
        tenantId: msg.tenantId,
        actorType: "system",
        action: "email.failed",
        category: "email",
        targetType: "message",
        targetId: msg.id,
        metadata: { providerEvent: type, to: msg.toAddress },
      }).catch(() => {});
    }
  }

  return NextResponse.json({ ok: true, received: true });
}
