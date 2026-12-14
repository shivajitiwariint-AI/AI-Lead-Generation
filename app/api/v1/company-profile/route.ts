import { canonicalIndustry } from "@/lib/industry";
export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/activity";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import { normalizeCatalogue } from "@/lib/offers-catalogue";
import type { Prisma } from "@prisma/client";

const profileSchema = z.object({
  industry: z.string().max(100).optional().nullable(),
  website: z.string().max(500).optional().nullable(),
  description: z.string().max(5000).optional().nullable(),
  products: z.array(z.record(z.string(), z.any())).optional().nullable(),
  services: z.array(z.record(z.string(), z.any())).optional().nullable(),
  properties: z.array(z.record(z.string(), z.any())).optional().nullable(),
  salesObjectives: z.array(z.record(z.string(), z.any())).optional().nullable(),
  targetMarket: z.record(z.string(), z.any()).optional().nullable(),
  onboardingCompleted: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "company" });
  if (denied) return denied;
  const profile = await prisma.companyProfile.findUnique({
    where: { tenantId: ctx.tenantId },
  });
  return NextResponse.json({ ...(profile ?? { tenantId: ctx.tenantId }), isSuperAdmin: ctx.isSuperAdmin });
}

export async function PUT(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  if (!ctx.permissions.includes("settings:write") && !ctx.isSuperAdmin) {
    return NextResponse.json(
      { error: { code: "FORBIDDEN", message: "Missing permission: settings:write" } },
      { status: 403 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "company", permission: "settings:write", activeSubscription:true });
  if (denied) return denied;

  const rl = await checkSharedRateLimit(
    [`company-profile-save:tenant:${ctx.tenantId}`, `company-profile-save:user:${ctx.userId}`],
    10,
    60 * 1000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many profile saves — slow down." } },
      { status: 429, headers: { "X-RateLimit-Remaining": String(rl.remaining), "X-RateLimit-Reset": String(rl.resetAt) } }
    );
  }

  try {
    const body = await req.json();
    if(body?.tenantId && body.tenantId!==ctx.tenantId) return NextResponse.json({error:{message:"Workspace changed. Reload this page."}},{status:409});
    const data = profileSchema.parse(body);

    // Never wipe per-country search schedules when onboarding saves targetMarket.
    // If the incoming targetMarket doesn't include searchFrequencies, keep the existing ones.
    let nextTarget = data.targetMarket ?? undefined;
    if (nextTarget && !("searchFrequencies" in nextTarget)) {
      const existing = await prisma.companyProfile.findUnique({
        where: { tenantId: ctx.tenantId },
      });
      const existingFreqs = (existing?.targetMarket as any)?.searchFrequencies;
      if (existingFreqs) {
        nextTarget = { ...nextTarget, searchFrequencies: existingFreqs };
      }
    }
    if (nextTarget) data.targetMarket = nextTarget;

    // Master Phase 4: normalize catalogue entries on save (validated URLs,
    // trimmed/length-capped strings, no invented prices). Entries without
    // a name are dropped; undefined fields keep existing values untouched.
    const normalizedProducts: Prisma.InputJsonValue | undefined =
      data.products !== undefined && data.products !== null
        ? (normalizeCatalogue(data.products) as unknown as Prisma.InputJsonValue)
        : undefined;
    const normalizedServices: Prisma.InputJsonValue | undefined =
      data.services !== undefined && data.services !== null
        ? (normalizeCatalogue(data.services) as unknown as Prisma.InputJsonValue)
        : undefined;

    const profile = await prisma.companyProfile.upsert({
      where: { tenantId: ctx.tenantId },
      create: {
        tenantId: ctx.tenantId,
        industry: canonicalIndustry(data.industry) || null,
        website: data.website ?? null,
        description: data.description ?? null,
        products: normalizedProducts ?? undefined,
        services: normalizedServices ?? undefined,
        properties: data.properties ?? undefined,
        salesObjectives: data.salesObjectives ?? undefined,
        targetMarket: data.targetMarket ?? undefined,
        onboardingCompleted: data.onboardingCompleted ?? false,
      },
      update: {
        // Partial updates must not wipe fields the caller did not send.
        ...(data.industry !== undefined ? { industry: canonicalIndustry(data.industry) || null } : {}),
        ...(data.website !== undefined ? { website: data.website } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        ...(normalizedProducts !== undefined ? { products: normalizedProducts } : {}),
        ...(normalizedServices !== undefined ? { services: normalizedServices } : {}),
        ...(data.properties !== undefined && data.properties !== null
          ? { properties: data.properties }
          : {}),
        ...(data.salesObjectives !== undefined && data.salesObjectives !== null
          ? { salesObjectives: data.salesObjectives }
          : {}),
        ...(data.targetMarket !== undefined && data.targetMarket !== null
          ? { targetMarket: data.targetMarket }
          : {}),
        ...(data.onboardingCompleted !== undefined
          ? { onboardingCompleted: data.onboardingCompleted }
          : {}),
      },
    });

    await recordAudit({
      tenantId: ctx.tenantId,
      actorId: ctx.userId,
      actorType: "user",
      action: "company_profile.updated",
      category: "config",
      targetType: "company_profile",
      targetId: profile.id,
      metadata: { industry: profile.industry },
    });

    return NextResponse.json(profile);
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

export const PATCH = PUT;
