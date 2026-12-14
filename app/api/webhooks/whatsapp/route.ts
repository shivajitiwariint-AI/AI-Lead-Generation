export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { recordAudit } from "@/lib/activity";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import {
  applyWhatsAppDeliveryStatus,
  findConfigByPhoneNumberId,
  findConfigBySignature,
  findConfigByVerifyToken,
  handleInboundWhatsAppMessage,
  loadWhatsAppConfigs,
  parseWhatsAppWebhook,
  safeTokenEqual,
  verifyWhatsAppSignature,
} from "@/lib/whatsapp";

/**
 * WhatsApp Cloud API webhook (Master Phase 13).
 *
 * GET  - Meta verification handshake against a tenant verify token or the
 *        platform WHATSAPP_VERIFY_TOKEN.
 * POST - requires X-Hub-Signature-256 (HMAC of the raw body with a tenant
 *        app secret or the platform app secret). Each message is mapped to a
 *        tenant by phone_number_id; a tenant-signed request may never write
 *        into another tenant's phone number. Messages are idempotent and
 *        delivery statuses only move forward.
 */
export async function GET(req: NextRequest) {
  const challenge = req.nextUrl.searchParams.get("hub.challenge");
  const mode = req.nextUrl.searchParams.get("hub.mode");
  const token = req.nextUrl.searchParams.get("hub.verify_token") ?? "";
  if (!challenge) {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: "Missing hub.challenge" } },
      { status: 400 }
    );
  }
  if (mode && mode !== "subscribe") {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: "Unsupported hub.mode" } },
      { status: 400 }
    );
  }

  const configs = await loadWhatsAppConfigs();
  const matched = findConfigByVerifyToken(token, configs);
  const envToken = (process.env.WHATSAPP_VERIFY_TOKEN ?? "").trim();
  const envMatched = envToken ? safeTokenEqual(token, envToken) : false;

  if (!matched && !envMatched) {
    await recordAudit({
      tenantId: null,
      actorType: "system",
      action: "webhook.rejected",
      category: "security",
      targetType: "webhook_event",
      targetId: null,
      metadata: { provider: "whatsapp", reason: "invalid verify token" },
    });
    return NextResponse.json(
      { error: { code: "INVALID_TOKEN", message: "Verification token mismatch" } },
      { status: 403 }
    );
  }
  return new NextResponse(challenge, { status: 200 });
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const rate = await checkSharedRateLimit([`webhook:whatsapp:${ip}`], 240, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many webhook requests" } },
      { status: 429 }
    );
  }

  const raw = await req.text();
  let body: unknown;
  try {
    body = JSON.parse(raw || "{}");
  } catch {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: "Invalid JSON" } },
      { status: 400 }
    );
  }

  const configs = await loadWhatsAppConfigs();
  const signature = req.headers.get("x-hub-signature-256");
  const signedConfig = findConfigBySignature(raw, signature, configs);
  const envSecret = (
    process.env.WHATSAPP_APP_SECRET ??
    process.env.META_APP_SECRET ??
    ""
  ).trim();
  const envSigned = !signedConfig && envSecret
    ? verifyWhatsAppSignature(raw, signature, envSecret)
    : false;

  if (!signedConfig && !envSigned) {
    await recordAudit({
      tenantId: null,
      actorType: "system",
      action: "webhook.rejected",
      category: "security",
      targetType: "webhook_event",
      targetId: null,
      metadata: { provider: "whatsapp", reason: "invalid signature", ip },
    });
    return NextResponse.json(
      { error: { code: "INVALID_SIGNATURE", message: "Invalid signature" } },
      { status: 401 }
    );
  }

  const parsed = parseWhatsAppWebhook(body);
  let processedMessages = 0;
  let duplicates = 0;
  let ignored = 0;
  let statusUpdates = 0;
  const errors: string[] = [];

  for (const message of parsed.messages) {
    const config = findConfigByPhoneNumberId(message.phoneNumberId, configs);
    // A tenant-signed webhook may only write to that tenant's own number.
    if (!config || (signedConfig && signedConfig.tenantId !== config.tenantId)) {
      ignored++;
      continue;
    }
    try {
      const result = await handleInboundWhatsAppMessage(config, message);
      if (result.duplicate) duplicates++;
      else processedMessages++;
    } catch (err: any) {
      errors.push(`message ${message.id}: ${String(err?.message ?? err).slice(0, 200)}`);
    }
  }

  for (const status of parsed.statuses) {
    const config = findConfigByPhoneNumberId(status.phoneNumberId, configs);
    if (!config || (signedConfig && signedConfig.tenantId !== config.tenantId)) {
      ignored++;
      continue;
    }
    try {
      if (await applyWhatsAppDeliveryStatus(config.tenantId, status)) statusUpdates++;
    } catch (err: any) {
      errors.push(`status ${status.id}: ${String(err?.message ?? err).slice(0, 200)}`);
    }
  }

  await recordAudit({
    tenantId: signedConfig?.tenantId ?? null,
    actorType: "system",
    action: "webhook.received",
    category: "security",
    targetType: "webhook_event",
    targetId: null,
    metadata: {
      provider: "whatsapp",
      processedMessages,
      duplicates,
      ignored,
      statusUpdates,
      errors,
    },
  });

  // Meta retries on non-2xx; per-message errors are logged, not replayed.
  return NextResponse.json({
    ok: true,
    processedMessages,
    duplicates,
    ignored,
    statusUpdates,
    errors,
  });
}
