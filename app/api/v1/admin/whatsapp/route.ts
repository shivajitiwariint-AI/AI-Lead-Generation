export const dynamic = "force-dynamic";

import { logger } from "@/lib/logger";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/activity";
import {
  loadWhatsAppConfig,
  maskWhatsAppConfig,
  mergeWhatsAppConfig,
  WHATSAPP_PROVIDER,
} from "@/lib/whatsapp";

const configSchema = z.object({
  phoneNumberId: z.string().min(3).max(100),
  businessAccountId: z.string().max(100).nullable().optional(),
  // "" keeps the stored secret, null clears it, a value replaces it.
  accessToken: z.string().min(10).max(2000).nullable().optional(),
  appSecret: z.string().min(10).max(200).nullable().optional(),
  verifyToken: z.string().min(6).max(200).nullable().optional(),
  enabled: z.boolean().optional(),
});

export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "integrations", permission: "integrations:read" });
  if (denied) return denied;

  const config = await loadWhatsAppConfig(ctx.tenantId);
  return NextResponse.json({
    data: maskWhatsAppConfig(config),
    webhookUrl: `${(process.env.APP_URL || "").replace(/\/$/, "")}/api/webhooks/whatsapp`,
  });
}

export async function PUT(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "integrations", permission: "integrations:write" });
  if (denied) return denied;

  try {
    const data = configSchema.parse(await req.json());
    const existing = await prisma.integration.findFirst({
      where: { tenantId: ctx.tenantId, provider: WHATSAPP_PROVIDER },
      orderBy: { createdAt: "asc" },
    });
    const configRef = mergeWhatsAppConfig(existing?.configRef ?? null, data);
    const enabled = data.enabled ?? true;

    if (existing) {
      await prisma.integration.update({
        where: { id: existing.id },
        data: { configRef, status: enabled ? "connected" : "disconnected" },
      });
    } else {
      await prisma.integration.create({
        data: {
          tenantId: ctx.tenantId,
          provider: WHATSAPP_PROVIDER,
          status: enabled ? "connected" : "disconnected",
          configRef,
        },
      });
    }

    await recordAudit({
      tenantId: ctx.tenantId,
      actorId: ctx.userId,
      actorType: "user",
      action: "whatsapp.config_updated",
      category: "config",
      targetType: "integration",
      targetId: existing?.id ?? null,
      metadata: {
        phoneNumberId: data.phoneNumberId,
        enabled,
        secretFields: ["accessToken", "appSecret", "verifyToken"].filter(
          (key) => (data as any)[key]
        ),
      },
    });

    const config = await loadWhatsAppConfig(ctx.tenantId);
    return NextResponse.json({ data: maskWhatsAppConfig(config) });
  } catch (err: any) {
    if (err?.name === "ZodError") {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: err.message } },
        { status: 400 }
      );
    }
    logger.error("WhatsApp config error:", err);
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: "Failed to save WhatsApp settings" } },
      { status: 500 }
    );
  }
}
