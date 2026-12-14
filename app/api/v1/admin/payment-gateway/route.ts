export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import type { PaymentGatewayConfig, PaymentGatewayMode, PaymentGatewayProvider } from "@prisma/client";
import { getAuthContext } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/activity";
import { encryptSecret } from "@/lib/encryption";

const PROVIDERS: PaymentGatewayProvider[] = ["RAZORPAY", "STRIPE"];
const MODES: PaymentGatewayMode[] = ["TEST", "LIVE"];

function forbidden() {
  return NextResponse.json(
    { error: { code: "FORBIDDEN", message: "Super admin only" } },
    { status: 403 }
  );
}

function badRequest(message: string) {
  return NextResponse.json(
    { error: { code: "VALIDATION_ERROR", message } },
    { status: 400 }
  );
}

function warningsFor(config: PaymentGatewayConfig) {
  const warnings: string[] = [];
  if (config.provider === "RAZORPAY" && config.keyId) {
    if (config.mode === "TEST" && config.keyId.startsWith("rzp_live_")) {
      warnings.push("This looks like a live Razorpay key, but the gateway is in Test mode.");
    }
    if (config.mode === "LIVE" && config.keyId.startsWith("rzp_test_")) {
      warnings.push("This looks like a test Razorpay key, but the gateway is in Live mode.");
    }
  }
  if (config.provider === "STRIPE" && config.keyId) {
    if (config.mode === "TEST" && config.keyId.startsWith("pk_live_")) {
      warnings.push("This looks like a live Stripe key, but the gateway is in Test mode.");
    }
    if (config.mode === "LIVE" && config.keyId.startsWith("pk_test_")) {
      warnings.push("This looks like a test Stripe key, but the gateway is in Live mode.");
    }
  }
  return warnings;
}

/** Never send secrets to the browser — only configuration state and hints. */
function serialize(config: PaymentGatewayConfig | null) {
  if (!config) {
    return {
      provider: "RAZORPAY" as PaymentGatewayProvider,
      mode: "TEST" as PaymentGatewayMode,
      enabled: false,
      keyId: null,
      keySecretConfigured: false,
      keySecretLastFour: null,
      webhookSecretConfigured: false,
      webhookSecretLastFour: null,
      manualPayPalEnabled: false,
      paypalLink: null,
      manualGooglePayEnabled: false,
      googlePayUpiId: null,
      manualPaymentNote: null,
      warnings: [] as string[],
      updatedAt: null,
    };
  }

  return {
    provider: config.provider,
    mode: config.mode,
    enabled: config.enabled,
    keyId: config.keyId,
    keySecretConfigured: Boolean(config.encryptedKeySecret),
    keySecretLastFour: config.keySecretLastFour,
    webhookSecretConfigured: Boolean(config.encryptedWebhookSecret),
    webhookSecretLastFour: config.webhookSecretLastFour,
    manualPayPalEnabled: config.manualPayPalEnabled,
    paypalLink: config.paypalLink,
    manualGooglePayEnabled: config.manualGooglePayEnabled,
    googlePayUpiId: config.googlePayUpiId,
    manualPaymentNote: config.manualPaymentNote,
    warnings: warningsFor(config),
    updatedAt: config.updatedAt,
  };
}

export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.isSuperAdmin) return forbidden();

  const config = await prisma.paymentGatewayConfig.findUnique({ where: { id: "global" } });
  return NextResponse.json({ data: serialize(config) });
}

export async function PUT(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.isSuperAdmin) return forbidden();

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return badRequest("Invalid JSON body");
  const input = body as Record<string, unknown>;

  const existing = await prisma.paymentGatewayConfig.findUnique({ where: { id: "global" } });

  const provider = String(input.provider ?? existing?.provider ?? "RAZORPAY").toUpperCase() as PaymentGatewayProvider;
  if (!PROVIDERS.includes(provider)) return badRequest("Choose a supported payment provider");

  const mode = String(input.mode ?? existing?.mode ?? "TEST").toUpperCase() as PaymentGatewayMode;
  if (!MODES.includes(mode)) return badRequest("Mode must be TEST or LIVE");

  const enabled =
    typeof input.enabled === "boolean" ? input.enabled : existing?.enabled ?? false;

  let keyId = existing?.keyId ?? null;
  if (input.keyId !== undefined) {
    keyId =
      typeof input.keyId === "string" && input.keyId.trim()
        ? input.keyId.trim().slice(0, 255)
        : null;
  }

  let encryptedKeySecret = existing?.encryptedKeySecret ?? null;
  let keySecretLastFour = existing?.keySecretLastFour ?? null;
  let encryptedWebhookSecret = existing?.encryptedWebhookSecret ?? null;
  let webhookSecretLastFour = existing?.webhookSecretLastFour ?? null;
  let keySecretChanged = false;
  let webhookSecretChanged = false;

  if (existing && existing.provider !== provider) {
    // Keys are provider-specific — never reuse a Razorpay secret for Stripe.
    if (!(typeof input.keySecret === "string" && input.keySecret.trim())) {
      encryptedKeySecret = null;
      keySecretLastFour = null;
    }
    if (!(typeof input.webhookSecret === "string" && input.webhookSecret.trim())) {
      encryptedWebhookSecret = null;
      webhookSecretLastFour = null;
    }
  }

  if (input.clearKeySecret === true) {
    encryptedKeySecret = null;
    keySecretLastFour = null;
    keySecretChanged = true;
  } else if (typeof input.keySecret === "string" && input.keySecret.trim()) {
    const secret = input.keySecret.trim();
    encryptedKeySecret = encryptSecret(secret);
    keySecretLastFour = secret.slice(-4);
    keySecretChanged = true;
  }

  if (input.clearWebhookSecret === true) {
    encryptedWebhookSecret = null;
    webhookSecretLastFour = null;
    webhookSecretChanged = true;
  } else if (typeof input.webhookSecret === "string" && input.webhookSecret.trim()) {
    const secret = input.webhookSecret.trim();
    encryptedWebhookSecret = encryptSecret(secret);
    webhookSecretLastFour = secret.slice(-4);
    webhookSecretChanged = true;
  }

  if (enabled) {
    if (!keyId) return badRequest("Add the API key ID before enabling the gateway");
    if (!encryptedKeySecret) return badRequest("Add the API secret before enabling the gateway");
  }

  const manualPayPalEnabled =
    typeof input.manualPayPalEnabled === "boolean"
      ? input.manualPayPalEnabled
      : existing?.manualPayPalEnabled ?? false;

  let paypalLink = existing?.paypalLink ?? null;
  if (input.paypalLink !== undefined) {
    paypalLink =
      typeof input.paypalLink === "string" && input.paypalLink.trim()
        ? input.paypalLink.trim().slice(0, 500)
        : null;
  }

  const manualGooglePayEnabled =
    typeof input.manualGooglePayEnabled === "boolean"
      ? input.manualGooglePayEnabled
      : existing?.manualGooglePayEnabled ?? false;

  let googlePayUpiId = existing?.googlePayUpiId ?? null;
  if (input.googlePayUpiId !== undefined) {
    googlePayUpiId =
      typeof input.googlePayUpiId === "string" && input.googlePayUpiId.trim()
        ? input.googlePayUpiId.trim().slice(0, 200)
        : null;
  }

  let manualPaymentNote = existing?.manualPaymentNote ?? null;
  if (input.manualPaymentNote !== undefined) {
    manualPaymentNote =
      typeof input.manualPaymentNote === "string" && input.manualPaymentNote.trim()
        ? input.manualPaymentNote.trim().slice(0, 500)
        : null;
  }

  if (manualPayPalEnabled) {
    if (!paypalLink) return badRequest("Add a PayPal payment link before enabling PayPal");
    if (!/^https?:\/\//i.test(paypalLink)) {
      return badRequest("The PayPal link must start with http:// or https://");
    }
  }

  if (manualGooglePayEnabled) {
    if (!googlePayUpiId) return badRequest("Add a Google Pay UPI ID before enabling Google Pay");
    if (!googlePayUpiId.includes("@")) {
      return badRequest("Enter a valid Google Pay UPI ID, for example business@okhdfcbank");
    }
  }

  const data = {
    provider,
    mode,
    enabled,
    keyId,
    encryptedKeySecret,
    keySecretLastFour,
    encryptedWebhookSecret,
    webhookSecretLastFour,
    manualPayPalEnabled,
    paypalLink,
    manualGooglePayEnabled,
    googlePayUpiId,
    manualPaymentNote,
    updatedBy: ctx.userId,
  };

  const config = await prisma.paymentGatewayConfig.upsert({
    where: { id: "global" },
    create: { id: "global", ...data },
    update: data,
  });

  await recordAudit({
    tenantId: ctx.tenantId,
    actorId: ctx.userId,
    actorType: "user",
    action: "payment_gateway.update",
    category: "billing",
    targetType: "payment_gateway",
    targetId: config.id,
    metadata: {
      provider,
      mode,
      enabled,
      keyIdLastFour: keyId ? keyId.slice(-4) : null,
      keySecretChanged,
      webhookSecretChanged,
      manualPayPalEnabled,
      manualGooglePayEnabled,
    },
  });

  return NextResponse.json({ data: serialize(config) });
}
