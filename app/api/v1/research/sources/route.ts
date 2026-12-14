export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/activity";
import { ensureManualResearchSources } from "@/lib/research-sources";

const sourceSchema = z.object({
  name: z.string().min(1).max(200),
  sourceType: z.enum(["manual", "directory", "search", "website", "social", "api"]),
  url: z.string().max(500).optional().nullable(),
  approved: z.boolean().optional(),
  config: z.object({provider:z.enum(["google_places","youtube","x","reddit","apollo","hunter"]),allowLive:z.literal(true)}).optional().nullable(),
});

export async function GET(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "research", permission: "leads:read" });
  if (denied) return denied;
  await ensureManualResearchSources(ctx.tenantId);
  const sources = await prisma.researchSource.findMany({
    where: { tenantId: ctx.tenantId, NOT: { sourceType: { startsWith: "discovery_" } } },
    orderBy: [{ approved: "desc" }, { createdAt: "desc" }],
  });
  return NextResponse.json(sources);
}

export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "research", permission: "leads:write", activeSubscription:true });
  if (denied) return denied;
  try {
    const body = await req.json();
    const data = sourceSchema.parse(body);
    if(data.sourceType==="api" && (!data.config || ctx.role!=="COMPANY_OWNER")) {
      return NextResponse.json({error:{message:"Owner authorization required for a live API."}},{status:403});
    }
    const source = await prisma.researchSource.create({
      data: {
        tenantId: ctx.tenantId,
        name: data.name,
        sourceType: data.sourceType,
        url: data.url ?? null,
        approved: data.approved ?? true,
        config: data.sourceType==="api" ? {...data.config,approvedBy:ctx.userId} : undefined,
      },
    });
    await recordAudit({
      tenantId: ctx.tenantId,
      actorId: ctx.userId,
      actorType: "user",
      action: "research.source_created",
      category: "research",
      targetType: "research_source",
      targetId: source.id,
      metadata: { name: source.name, sourceType: source.sourceType, approved: source.approved },
    });
    return NextResponse.json(source, { status: 201 });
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
