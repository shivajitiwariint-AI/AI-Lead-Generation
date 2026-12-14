export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { createHash, createHmac, timingSafeEqual } from "crypto";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/activity";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import { decryptSecret } from "@/lib/encryption";
import { assignPlanToTenant } from "@/lib/billing";

/**
 * Verified payment webhook receiver (Subscription S6).
 *
 * Supports Razorpay (`x-razorpay-signature` = HMAC-SHA256(rawBody, secret))
 * and Stripe (`stripe-signature: t=…,v1=…` over `t.rawBody`). A subscription
 * is activated ONLY when the signature verifies AND the payload carries
 * tenant/plan metadata created server-side. Frontend success messages have
 * no effect here. Idempotent via WebhookEvent.externalEventId + Payment
 * reference de-duplication. No checkout/order creation lives here (no paid
 * services are introduced by this change); manual invoice activation flows
 * through the Super Admin payments API instead.
 */

function timingSafeHexEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

async function resolveWebhookSecret(provider: "razorpay" | "stripe"): Promise<string> {
  try {
    const cfg = await prisma.paymentGatewayConfig.findUnique({ where: { id: "global" } });
    if (cfg?.encryptedWebhookSecret) {
      try {
        return decryptSecret(cfg.encryptedWebhookSecret).trim();
      } catch {
        /* fall through to env */
      }
    }
  } catch {}
  const envKey =
    provider === "razorpay" ? "RAZORPAY_WEBHOOK_SECRET" : "STRIPE_WEBHOOK_SECRET";
  return (process.env[envKey] ?? process.env.WEBHOOK_SECRET ?? "").trim();
}

function verifyRazorpay(raw: string, signature: string, secret: string): boolean {
  if (!signature || !secret) return false;
  const expected = createHmac("sha256", secret).update(raw).digest("hex");
  return timingSafeHexEqual(expected, signature.trim().toLowerCase());
}

function verifyStripe(raw: string, header: string, secret: string): boolean {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(
    header.split(",").map((kv) => {
      const idx = kv.indexOf("=");
      return [kv.slice(0, idx).trim(), kv.slice(idx + 1).trim()];
    })
  );
  const t = parts.t;
  const v1 = parts.v1;
  if (!t || !v1) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex");
  return timingSafeHexEqual(expected, v1.toLowerCase());
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const rl = await checkSharedRateLimit([`payment-webhook:ip:${ip}`], 200, 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many webhook requests" } },
      { status: 429 }
    );
  }

  const raw = await req.text();
  const razorpaySig = req.headers.get("x-razorpay-signature") ?? "";
  const stripeSig = req.headers.get("stripe-signature") ?? "";
  const provider: "razorpay" | "stripe" = razorpaySig ? "razorpay" : "stripe";
  const secret = await resolveWebhookSecret(provider);
  if (!secret || secret.length < 8) {
    return NextResponse.json(
      { error: { code: "NOT_CONFIGURED", message: "Payment webhook secret is not configured" } },
      { status: 503 }
    );
  }

  const valid =
    provider === "razorpay"
      ? verifyRazorpay(raw, razorpaySig, secret)
      : verifyStripe(raw, stripeSig, secret);
  if (!valid) {
    await recordAudit({
      tenantId: null,
      actorType: "system",
      action: "webhook.rejected",
      category: "security",
      targetType: "payment_webhook",
      targetId: null,
      metadata: { provider, reason: "invalid signature", ip },
    }).catch(() => {});
    return NextResponse.json(
      { error: { code: "INVALID_SIGNATURE", message: "Invalid payment webhook signature" } },
      { status: 401 }
    );
  }

  let body: any;
  try {
    body = JSON.parse(raw || "{}");
  } catch {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: "Invalid JSON" } },
      { status: 400 }
    );
  }

  const isRazorpaySuccess =
    provider === "razorpay" && (body?.event === "payment.captured" || body?.event === "order.paid");
  const isStripeSuccess =
    provider === "stripe" &&
    (body?.type === "payment_intent.succeeded" || body?.type === "checkout.session.completed");

  const eventId =
    provider === "razorpay"
      ? String(body?.payload?.payment?.entity?.id ?? body?.id ?? `rp_${Date.now()}`)
      : String(body?.id ?? `st_${Date.now()}`);
  const externalEventId = `${provider}:${eventId}`;

  const existing = await prisma.webhookEvent.findUnique({ where: { externalEventId } }).catch(() => null);
  if (existing) {
    return NextResponse.json({ ok: true, duplicate: true });
  }
  await prisma.webhookEvent.create({
    data: { tenantId: "platform", provider, externalEventId, processedAt: new Date() },
  }).catch(() => {});

  if (!isRazorpaySuccess && !isStripeSuccess) {
    return NextResponse.json({ ok: true, received: true, ignored: true });
  }

  const entity =
    provider === "razorpay"
      ? body?.payload?.payment?.entity ?? {}
      : (body?.data?.object ?? {});
  const metadata = (entity.metadata ?? entity.notes ?? {}) as Record<string, unknown>;
  const tenantId = typeof metadata.tenantId === "string" ? metadata.tenantId : null;
  const planId = typeof metadata.planId === "string" ? metadata.planId : null;
  const providerPaymentId = String(entity.id ?? eventId);
  const amountRaw = Number(entity.amount ?? 0);
  const amount = Number.isFinite(amountRaw) ? Math.round(amountRaw / 100) : 0;
  const currency = String(entity.currency ?? "INR").toUpperCase().slice(0, 10);

  if (!tenantId || !planId) {
    await recordAudit({
      tenantId: null,
      actorType: "system",
      action: "payment.webhook_unmatched",
      category: "billing",
      targetType: "payment_webhook",
      targetId: externalEventId,
      metadata: { provider, providerPaymentId, reason: "missing tenant/plan metadata" },
    }).catch(() => {});
    return NextResponse.json({ ok: true, received: true, unmatched: true });
  }

  // Idempotent payment recording by provider reference.
  const duplicatePayment = await prisma.payment.findFirst({
    where: { reference: providerPaymentId, method: provider },
  });
  if (duplicatePayment?.status === "PAID") {
    return NextResponse.json({ ok: true, duplicate: true });
  }

  const subscription = await assignPlanToTenant(tenantId, planId, "ACTIVE");
  const payment = duplicatePayment
    ? await prisma.payment.update({
        where: { id: duplicatePayment.id },
        data: { status: "PAID", paidAt: new Date(), subscriptionId: subscription.id, amount, currency },
      })
    : await prisma.payment.create({
        data: {
          tenantId,
          planId,
          subscriptionId: subscription.id,
          amount,
          currency,
          status: "PAID",
          method: provider,
          reference: providerPaymentId,
          paidAt: new Date(),
        },
      });

  await recordAudit({
    tenantId,
    actorType: "system",
    action: "subscription.assign",
    category: "billing",
    targetType: "subscription",
    targetId: subscription.id,
    metadata: { planId, via: "payment_webhook", provider, paymentId: payment.id },
  }).catch(() => {});

  return NextResponse.json({ ok: true, received: true, paymentId: payment.id });
}
