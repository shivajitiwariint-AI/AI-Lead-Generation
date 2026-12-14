export const dynamic = "force-dynamic";

import { logger } from "@/lib/logger";
import { NextRequest, NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleBounceWebhook } from "@/lib/smtp";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import { recordAudit } from "@/lib/activity";
import { safeError } from "@/lib/utils";

const bounceSchema = z.object({
  tenantId: z.string().min(1).max(100),
  to: z.string().email().max(255),
  bounceReason: z.string().min(1).max(200),
  messageId: z.string().max(200).optional().nullable(),
});

function secretMatches(provided: string, secret: string): boolean {
  // Compare hashes so length differences do not leak via early exit.
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b);
}

/**
 * Bounce webhook receiver.
 *
 * Previously unauthenticated: anyone could post a tenantId + email address
 * and poison that company's suppression list. It now requires the shared
 * webhook secret (WEBHOOK_SECRET) via `x-bounce-secret` or
 * `Authorization: Bearer <secret>`, fails closed when unconfigured, is
 * rate-limited per IP, and validates the payload.
 */
export async function POST(req: NextRequest) {
  try {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
    const rl = await checkSharedRateLimit([`bounce:ip:${ip}`], 200, 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: { code: "RATE_LIMIT", message: "Too many requests" } },
        { status: 429 }
      );
    }

    const secret = (process.env.WEBHOOK_SECRET ?? process.env.RESEND_WEBHOOK_SECRET ?? "").trim();
    if (!secret || secret.length < 16) {
      return NextResponse.json(
        { error: { code: "NOT_CONFIGURED", message: "Bounce webhook secret is not configured" } },
        { status: 503 }
      );
    }

    const provided =
      req.headers.get("x-bounce-secret")?.trim() ||
      req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ||
      "";
    if (!provided || !secretMatches(provided, secret)) {
      await recordAudit({
        tenantId: null,
        actorType: "system",
        action: "webhook.rejected",
        category: "security",
        targetType: "bounce_webhook",
        targetId: null,
        metadata: { reason: "invalid bounce secret", ip },
      }).catch(() => {});
      return NextResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Invalid webhook secret" } },
        { status: 401 }
      );
    }

    const data = bounceSchema.parse(await req.json());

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

    await handleBounceWebhook({
      tenantId: data.tenantId,
      to: data.to,
      bounceReason: data.bounceReason,
      messageId: data.messageId ?? undefined,
    });

    return NextResponse.json({ ok: true });
  } catch (err: any) {
    if (err?.name === "ZodError") {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Invalid bounce payload" } },
        { status: 400 }
      );
    }
    logger.error("[bounce] webhook error:", err?.message);
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: safeError(err) } },
        { status: 500 }
    );
  }
}
