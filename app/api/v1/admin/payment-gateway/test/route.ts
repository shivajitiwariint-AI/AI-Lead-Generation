export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import type { PaymentGatewayProvider } from "@prisma/client";
import { getAuthContext } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { decryptSecret } from "@/lib/encryption";
import { recordAudit } from "@/lib/activity";

function forbidden() {
  return NextResponse.json(
    { error: { code: "FORBIDDEN", message: "Super admin only" } },
    { status: 403 }
  );
}

export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.isSuperAdmin) return forbidden();

  const body = await req.json().catch(() => ({}));
  const input = (body ?? {}) as Record<string, unknown>;

  const config = await prisma.paymentGatewayConfig.findUnique({ where: { id: "global" } });

  const provider = String(
    input.provider ?? config?.provider ?? "RAZORPAY"
  ).toUpperCase() as PaymentGatewayProvider;
  const keyId =
    (typeof input.keyId === "string" && input.keyId.trim()) || config?.keyId || "";
  const suppliedSecret =
    typeof input.keySecret === "string" && input.keySecret.trim()
      ? input.keySecret.trim()
      : null;

  let keySecret = suppliedSecret;
  if (!keySecret && config?.encryptedKeySecret) {
    try {
      keySecret = decryptSecret(config.encryptedKeySecret);
    } catch {
      return NextResponse.json(
        {
          error: {
            code: "DECRYPT_FAILED",
            message: "The saved API secret could not be read. Re-enter it and save.",
          },
        },
        { status: 500 }
      );
    }
  }

  if (!keyId || !keySecret) {
    return NextResponse.json(
      {
        error: {
          code: "MISSING_CREDENTIALS",
          message: "Enter and save an API key and secret before testing.",
        },
      },
      { status: 400 }
    );
  }

  let url = "";
  const headers: Record<string, string> = {};
  if (provider === "RAZORPAY") {
    url = "https://api.razorpay.com/v1/payments?count=1";
    headers.Authorization = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;
  } else if (provider === "STRIPE") {
    url = "https://api.stripe.com/v1/balance";
    headers.Authorization = `Bearer ${keySecret}`;
  } else {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: "Unsupported payment provider" } },
      { status: 400 }
    );
  }

  let ok = false;
  let message = "";
  let statusCode = 0;

  try {
    const response = await fetch(url, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });
    statusCode = response.status;

    if (response.ok) {
      ok = true;
      message = "Connection successful — the gateway accepted these credentials.";
    } else if (response.status === 401) {
      message = "The gateway rejected these credentials (401 Unauthorized).";
    } else if (response.status === 403) {
      message = "Credentials are valid but do not have the required permission (403 Forbidden).";
    } else {
      message = `The gateway returned HTTP ${response.status}. Check the key and account status.`;
    }
  } catch (error: any) {
    message =
      error?.name === "TimeoutError"
        ? "The gateway did not respond in time. Try again."
        : "Could not reach the gateway. Check the server's internet connection.";
  }

  await recordAudit({
    tenantId: ctx.tenantId,
    actorId: ctx.userId,
    actorType: "user",
    action: "payment_gateway.test",
    category: "billing",
    targetType: "payment_gateway",
    targetId: "global",
    metadata: {
      provider,
      success: ok,
      statusCode,
      keyIdLastFour: keyId.slice(-4),
      method: suppliedSecret ? "unsaved-credentials" : "saved-credentials",
    },
  });

  if (!ok) {
    return NextResponse.json(
      { error: { code: "GATEWAY_TEST_FAILED", message } },
      { status: 400 }
    );
  }

  return NextResponse.json({
    data: { ok: true, provider, message },
  });
}
