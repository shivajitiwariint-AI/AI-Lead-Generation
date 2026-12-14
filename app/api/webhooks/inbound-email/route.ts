export const dynamic = "force-dynamic";

import { logger } from "@/lib/logger";
import { NextRequest, NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/activity";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import { handleInboundEmail, inboundEventKey, normalizeEmailAddress } from "@/lib/replies";

/**
 * Inbound email webhook (Master Phase 10).
 *
 * HMAC-SHA256(raw body, WEBHOOK_SECRET) in `x-webhook-signature` (or
 * `x-resend-signature`). Fails closed when the secret is missing. The
 * provider/router forwards each received reply; this route stores it,
 * classifies it, stops the lead's sequence and audits the outcome.
 * Idempotent per provider event id (or a deterministic content hash).
 */

const inboundSchema = z.object({
  tenantId: z.string().min(1).max(100),
  from: z.string().min(3).max(500),
  to: z.string().max(500).optional().nullable(),
  subject: z.string().max(1000).optional().nullable(),
  text: z.string().max(200_000).optional().nullable(),
  html: z.string().max(500_000).optional().nullable(),
  inReplyTo: z.string().max(500).optional().nullable(),
  eventId: z.string().max(255).optional().nullable(),
});

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const rl = await checkSharedRateLimit([`inbound:ip:${ip}`], 200, 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many inbound requests" } },
      { status: 429 }
    );
  }

  const secret = (process.env.WEBHOOK_SECRET ?? process.env.RESEND_WEBHOOK_SECRET ?? "").trim();
  if (!secret || secret.length < 16) {
    return NextResponse.json(
      { error: { code: "NOT_CONFIGURED", message: "Inbound webhook secret is not configured" } },
      { status: 503 }
    );
  }

  const raw = await req.text();
  const sig = (req.headers.get("x-webhook-signature") ?? req.headers.get("x-resend-signature") ?? "").trim();
  const expected = createHmac("sha256", secret).update(raw).digest("hex");
  let valid = false;
  try {
    const a = Buffer.from(sig, "utf8");
    const b = Buffer.from(expected, "utf8");
    valid = a.length === b.length && timingSafeEqual(a,b);
  } catch {
    valid = false;
  }
  if (!valid) {
    await recordAudit({
      tenantId: null,
      actorType: "system",
      action: "webhook.rejected",
      category: "security",
      targetType: "inbound_email",
      targetId: null,
      metadata: { reason: "invalid inbound signature", ip },
    }).catch(() => {});
    return NextResponse.json(
      { error: { code: "INVALID_SIGNATURE", message: "Invalid signature" } },
      { status: 401 }
    );
  }

  let body: unknown;
  try {
    body = JSON.parse(raw || "{}");
  } catch {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: "Invalid JSON" } },
      { status: 400 }
    );
  }

  try {
    const data = inboundSchema.parse(body);
    const from = normalizeEmailAddress(data.from);
    if (!from) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Invalid sender address" } },
        { status: 400 }
      );
    }

    const tenant = await prisma.tenant.findUnique({
      where: { id: data.tenantId },
      select: { id: true },
    });
    if (!tenant) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Unknown workspace" } },
        { status: 404 }
      );
    }

    const eventId =
      data.eventId?.trim() ||
      inboundEventKey({
        tenantId: data.tenantId,
        from,
        subject: data.subject ?? null,
        body: data.text ?? data.html ?? null,
        inReplyTo: data.inReplyTo ?? null,
      });

    const event = await prisma.webhookEvent.upsert({
      where: { externalEventId: eventId },
      update: {},
      create: {
        tenantId: data.tenantId,
        provider: "inbound_email",
        externalEventId: eventId,
      },
    });
    if (event.processedAt) {
      return NextResponse.json({ ok: true, duplicate: true });
    }

    const result = await handleInboundEmail({
      tenantId: data.tenantId,
      from,
      to: data.to ?? null,
      subject: data.subject ?? null,
      text: data.text ?? null,
      html: data.html ?? null,
      inReplyTo: data.inReplyTo ?? null,
      providerEventId: eventId,
    });

    await prisma.webhookEvent
      .update({ where: { id: event.id }, data: { processedAt: new Date() } })
      .catch(() => {});

    return NextResponse.json({
      ok: true,
      matched: result.matched,
      leadId: result.leadId,
      messageId: result.messageId,
      canceledFollowups: result.canceledFollowups,
      classification: result.classification,
    });
  } catch (err: any) {
    if (err?.name === "ZodError") {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Invalid inbound email payload" } },
        { status: 400 }
      );
    }
    logger.error("[inbound-email] error:", err?.message);
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: "Failed to process inbound email" } },
      { status: 500 }
    );
  }
}
